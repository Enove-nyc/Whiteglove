import type { NextRequest } from "next/server";
import { stayReview } from "@/lib/duffel-stay-review-route";
export function POST(request: NextRequest) { return stayReview(request, "rates"); }
