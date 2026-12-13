"use client";

import { createContext, useContext } from "react";
import { TRIP_COPY, type CallLang } from "@/lib/trip-page-copy";

/** The trip page's language (?lang=es|he), set once by FamilyTripShell for everything inside it. */
export const TripLangContext = createContext<CallLang>("en");
export function useTripLang(): CallLang { return useContext(TripLangContext); }
export function useTripCopy() { return TRIP_COPY[useContext(TripLangContext)]; }
