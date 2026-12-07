import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { accessToken } from "@/lib/secure-access";
import { POST as rates } from "@/app/api/hotels/rates/route";
import { POST as quote } from "@/app/api/hotels/quote/route";
import { POST as book } from "@/app/api/hotels/book/route";

test("hotel rates, quote and test-only booking preserve required review information",async t=>{
  for (const [key,value] of Object.entries({DUFFEL_ACCESS_TOKEN:"duffel_test_fixture",UPSTASH_REDIS_REST_URL:"https://redis.test.invalid",UPSTASH_REDIS_REST_TOKEN:"test-only"})){
    const previous=process.env[key];process.env[key]=value;
    t.after(()=>{if(previous===undefined)delete process.env[key];else process.env[key]=previous;});
  }
  const origin="https://www.whitegloveitineraries.com";
  const request=(path:string,data:unknown)=>new NextRequest(origin+path,{method:"POST",headers:{origin,host:"www.whitegloveitineraries.com",cookie:`white_glove_admin=${accessToken("admin")}`,"content-type":"application/json"},body:JSON.stringify(data)});
  const rate={id:"rat_sample",name:"Room only",payment_type:"pay_now",total_amount:"200",total_currency:"USD",tax_amount:"10",tax_currency:"USD",fee_amount:"5",fee_currency:"USD",due_at_accommodation_amount:"8",due_at_accommodation_currency:"USD",available_payment_methods:[["card","balance"]],conditions:[{title:"Parking",description:"Paid separately"}],cancellation_timeline:[{before:"2027-12-01T12:00:00Z",refund_amount:"200",currency:"USD"}]};
  const accommodation={name:"Duffel Test Hotel",location:{address:{line_one:"Sample address",city_name:"Test City"}},check_in_information:{check_in_after_time:"15:00",check_out_before_time:"11:00"},key_collection:{instructions:"Collect at reception"},rooms:[{name:"Successful Booking by Card",rates:[rate]}]};
  const common={...rate,accommodation,guests:[{type:"adult"},{type:"adult"}],rooms:1,check_in_date:"2027-12-02",check_out_date:"2027-12-04"};
  let ordered=0;
  t.mock.method(globalThis,"fetch",async(url:string,init?:RequestInit)=>{
    if(url.startsWith("https://redis.test.invalid/incr/")||url.startsWith("https://redis.test.invalid/expire/"))return Response.json({result:1});
    if(url==="https://redis.test.invalid")return Response.json({result:"OK"});
    if(url.endsWith("fetch_all_rates"))return Response.json({data:{...common,id:"srr_sample"}});
    if(url.endsWith("/stays/quotes")||url.endsWith("/stays/quotes/quo_sample"))return Response.json({data:{...common,id:"quo_sample"}});
    if(url.endsWith("/stays/bookings")){ordered++;const sent=JSON.parse(String(init?.body)).data;assert.equal(sent.guests.length,2);assert.equal(sent.payment,undefined);return Response.json({data:{...common,id:"bok_sample",reference:"TEST123",confirmed_at:"2027-11-01T12:00:00Z",status:"confirmed"}});}
    throw Error("Unexpected request");
  });
  const result=await rates(request("/api/hotels/rates",{resultId:"srr_sample"}));
  assert.equal(result.status,200);
  assert.equal((await result.json()).review.rates[0].cardAllowed,true);
  const quoted=await quote(request("/api/hotels/quote",{rateId:"rat_sample"}));
  assert.equal(quoted.status,200);
  const review=(await quoted.json()).review;
  assert.equal(review.total,"USD 200");assert.equal(review.tax,"USD 10");assert.equal(review.fee,"USD 5");assert.equal(review.dueAtProperty,"USD 8");assert.equal(review.guestCount,2);
  const body={quoteId:review.id,total:review.total,threeDSecureSessionId:"3ds_fixture",guests:[{given_name:"Test",family_name:"One"},{given_name:"Test",family_name:"Two"}],email:"test@example.com",phone:"+15555550100"};
  const booked=await book(request("/api/hotels/book",body));assert.equal(booked.status,200);assert.equal((await booked.json()).booking.bookingReference,"TEST123");
  process.env.DUFFEL_ACCESS_TOKEN="duffel_live_fixture";
  assert.equal((await book(request("/api/hotels/book",body))).status,403);
  assert.equal(ordered,1);
});
