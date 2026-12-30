/** MET Norway symbol_code to a short weather kind. The raw code is never shown. */
export type WeatherKind = "sun" | "partly" | "cloud" | "rain" | "snow" | "fog" | "thunder";

export function weatherKind(code: string | undefined): WeatherKind | null {
  if (!code) return null;
  const key = code.toLowerCase().replace(/_(day|night|polartwilight)$/i, "");
  if (key.includes("thunder")) return "thunder";
  if (key.includes("snow") || key.includes("sleet")) return "snow";
  if (key.includes("rain") || key.includes("shower")) return "rain";
  if (key.includes("fog")) return "fog";
  if (key === "cloudy") return "cloud";
  if (key.includes("partly") || key.includes("fair")) return "partly";
  if (key.includes("clear")) return "sun";
  return "cloud";
}

export const WEATHER_LABEL: Record<"en" | "es" | "he", Record<WeatherKind, string>> = {
  en: { sun: "Clear", partly: "Partly cloudy", cloud: "Cloudy", rain: "Rain", snow: "Snow", fog: "Fog", thunder: "Thunder" },
  es: { sun: "Despejado", partly: "Parcialmente nublado", cloud: "Nublado", rain: "Lluvia", snow: "Nieve", fog: "Niebla", thunder: "Tormenta" },
  he: { sun: "בהיר", partly: "מעונן חלקית", cloud: "מעונן", rain: "גשם", snow: "שלג", fog: "ערפל", thunder: "סופת רעמים" },
};
