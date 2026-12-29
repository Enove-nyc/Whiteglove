export type ReadbackTraveler = {
  firstName: string;
  lastName: string;
  bornOn: string;
  passportNumber?: string;
};

export type ReadbackRow = {
  fullName: string;
  bornOn: string;
  passportName: string | null;
};

export function passengerReadback(travelers: ReadbackTraveler[]): ReadbackRow[] {
  return travelers.map((traveler) => {
    const fullName = `${traveler.firstName.trim()} ${traveler.lastName.trim()}`.trim();
    const passportName = traveler.passportNumber?.trim() ? fullName : null;
    return { fullName, bornOn: traveler.bornOn.trim(), passportName };
  });
}

export const READBACK_COPY = {
  en: { title: "Check names", name: "Name", born: "Date of birth", passport: "Passport name", edit: "Edit", confirm: "Names match ID", payBlocked: "Confirm names before payment" },
  es: { title: "Revisa los nombres", name: "Nombre", born: "Fecha de nacimiento", passport: "Nombre del pasaporte", edit: "Editar", confirm: "Los nombres coinciden con el documento", payBlocked: "Confirma los nombres antes de pagar" },
  he: { title: "בדקו את השמות", name: "שם", born: "תאריך לידה", passport: "שם בדרכון", edit: "עריכה", confirm: "השמות תואמים לתעודה", payBlocked: "אשרו את השמות לפני התשלום" },
} as const;

export function readbackLang(lang: string | undefined): keyof typeof READBACK_COPY {
  const value = (lang || "en").slice(0, 2).toLowerCase();
  return value === "es" || value === "he" ? value : "en";
}
