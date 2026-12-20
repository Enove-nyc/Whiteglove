import assert from "node:assert/strict";
import { test } from "node:test";
import { budgetTotals, normalizeTripBudget } from "../data/trip-budget";
test("trip budget separates currencies and uses precise totals", () => {
  assert.deepEqual(budgetTotals([
    {id:"1",label:"Stay",currency:"USD",estimated:0.1,actual:14},
    {id:"2",label:"Train",currency:"USD",estimated:0.2,actual:7.12},
    {id:"3",label:"Museum",currency:"EUR",estimated:30,actual:28},
  ]), [{currency:"USD",estimated:0.3,actual:21.12},{currency:"EUR",estimated:30,actual:28}]);
});
test("trip budget rejects invalid currency and clamps unsafe amounts", () => {
  assert.deepEqual(normalizeTripBudget([null,{id:"1",label:"Other",currency:"?",estimated:10,actual:10},{id:"2",label:"Stay",currency:"USD",estimated:-1,actual:Infinity}]), [{id:"2",label:"Stay",currency:"USD",estimated:0,actual:0}]);
});
