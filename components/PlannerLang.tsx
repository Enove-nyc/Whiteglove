"use client";

import { useEffect } from "react";

const ES: Record<string, string> = {
  "My trip · Editing": "Mi viaje · Editando",
  "· Editing": "· Editando",
  "Sign in to save this browser draft": "Inicia sesión para guardar este borrador del navegador",
  Preview: "Vista previa",
  "Trip budget": "Presupuesto del viaje",
  "Plan your trip": "Planifica tu viaje",
  "View trip setup": "Ver configuración del viaje",
  "Hide trip setup": "Ocultar configuración del viaje",
  "Start with your trip dates": "Empieza con las fechas de tu viaje",
  "Trip name": "Nombre del viaje",
  "First day": "Primer día",
  "Last day": "Último día",
  "Trip details": "Detalles del viaje",
  "Add bookings": "Añadir reservas",
  "Daily schedule": "Horario diario",
  "Travelers & sharing": "Viajeros y uso compartido",
  "Add flight": "Añadir vuelo",
  "Add hotel": "Añadir hotel",
  "Preview the whole itinerary": "Vista previa del itinerario completo",
  "Print / PDF": "Imprimir / PDF",
  "Share this itinerary": "Compartir este itinerario",
  Travelers: "Viajeros",
  "Add a traveler": "Añadir un viajero",
  Itinerary: "Itinerario",
  Templates: "Plantillas",
  "Find travel": "Buscar viajes",
  "Ask AI": "Preguntar a la IA",
  "Sign in": "Iniciar sesión",
  "Choose a date": "Elige una fecha",
  "Start date": "Fecha de inicio",
  "End date": "Fecha de fin",
  Save: "Guardar",
  Saved: "Guardado",
  Cancel: "Cancelar",
  Edit: "Editar",
  Remove: "Eliminar",
  Notes: "Notas",
  Flights: "Vuelos",
  Lodging: "Alojamiento",
  Activities: "Actividades",
  "Packing checklist": "Lista de equipaje",
  "← Back to all itineraries": "← Volver a todos los itinerarios",
};

const HE: Record<string, string> = {
  "My trip · Editing": "\u05d4\u05d8\u05d9\u05d5\u05dc \u05e9\u05dc\u05d9 · \u05e2\u05e8\u05d9\u05db\u05d4",
  "· Editing": "· \u05e2\u05e8\u05d9\u05db\u05d4",
  "Sign in to save this browser draft": "\u05d4\u05ea\u05d7\u05d1\u05e8\u05d5 \u05db\u05d3\u05d9 \u05dc\u05e9\u05de\u05d5\u05e8 \u05d0\u05ea \u05d4\u05d8\u05d9\u05d5\u05d8\u05d4 \u05d1\u05d3\u05e4\u05d3\u05e4\u05df",
  Preview: "\u05ea\u05e6\u05d5\u05d2\u05d4 \u05de\u05e7\u05d3\u05d9\u05de\u05d4",
  "Trip budget": "\u05ea\u05e7\u05e6\u05d9\u05d1 \u05d4\u05d8\u05d9\u05d5\u05dc",
  "Plan your trip": "\u05ea\u05db\u05e0\u05e0\u05d5 \u05d0\u05ea \u05d4\u05d8\u05d9\u05d5\u05dc",
  "View trip setup": "\u05d4\u05e6\u05d2\u05ea \u05d4\u05d2\u05d3\u05e8\u05ea \u05d4\u05d8\u05d9\u05d5\u05dc",
  "Hide trip setup": "\u05d4\u05e1\u05ea\u05e8\u05ea \u05d4\u05d2\u05d3\u05e8\u05ea \u05d4\u05d8\u05d9\u05d5\u05dc",
  "Start with your trip dates": "\u05d4\u05ea\u05d7\u05d9\u05dc\u05d5 \u05de\u05ea\u05d0\u05e8\u05d9\u05db\u05d9 \u05d4\u05d8\u05d9\u05d5\u05dc",
  "Trip name": "\u05e9\u05dd \u05d4\u05d8\u05d9\u05d5\u05dc",
  "First day": "\u05d9\u05d5\u05dd \u05e8\u05d0\u05e9\u05d5\u05df",
  "Last day": "\u05d9\u05d5\u05dd \u05d0\u05d7\u05e8\u05d5\u05df",
  "Trip details": "\u05e4\u05e8\u05d8\u05d9 \u05d4\u05d8\u05d9\u05d5\u05dc",
  "Add bookings": "\u05d4\u05d5\u05e1\u05e4\u05ea \u05d4\u05d6\u05de\u05e0\u05d5\u05ea",
  "Daily schedule": "\u05dc\u05d5\u05d7 \u05d9\u05d5\u05de\u05d9",
  "Travelers & sharing": "\u05e0\u05d5\u05e1\u05e2\u05d9\u05dd \u05d5\u05e9\u05d9\u05ea\u05d5\u05e3",
  "Add flight": "\u05d4\u05d5\u05e1\u05e4\u05ea \u05d8\u05d9\u05e1\u05d4",
  "Add hotel": "\u05d4\u05d5\u05e1\u05e4\u05ea \u05de\u05dc\u05d5\u05df",
  "Preview the whole itinerary": "\u05ea\u05e6\u05d5\u05d2\u05d4 \u05de\u05e7\u05d3\u05d9\u05de\u05d4 \u05e9\u05dc \u05db\u05dc \u05d4\u05de\u05e1\u05dc\u05d5\u05dc",
  "Print / PDF": "\u05d4\u05d3\u05e4\u05e1\u05d4 / PDF",
  "Share this itinerary": "\u05e9\u05d9\u05ea\u05d5\u05e3 \u05d4\u05de\u05e1\u05dc\u05d5\u05dc",
  Travelers: "\u05e0\u05d5\u05e1\u05e2\u05d9\u05dd",
  "Add a traveler": "\u05d4\u05d5\u05e1\u05e4\u05ea \u05e0\u05d5\u05e1\u05e2",
  Itinerary: "\u05de\u05e1\u05dc\u05d5\u05dc",
  Templates: "\u05ea\u05d1\u05e0\u05d9\u05d5\u05ea",
  "Find travel": "\u05d7\u05d9\u05e4\u05d5\u05e9 \u05e0\u05e1\u05d9\u05e2\u05d4",
  "Ask AI": "\u05e9\u05d0\u05dc\u05d5 \u05d0\u05ea \u05d4\u05d1\u05d9\u05e0\u05d4",
  "Sign in": "\u05d4\u05ea\u05d7\u05d1\u05e8\u05d5\u05ea",
  "Choose a date": "\u05d1\u05d7\u05e8\u05d5 \u05ea\u05d0\u05e8\u05d9\u05da",
  "Start date": "\u05ea\u05d0\u05e8\u05d9\u05da \u05d4\u05ea\u05d7\u05dc\u05d4",
  "End date": "\u05ea\u05d0\u05e8\u05d9\u05da \u05e1\u05d9\u05d5\u05dd",
  Save: "\u05e9\u05de\u05d9\u05e8\u05d4",
  Saved: "\u05e0\u05e9\u05de\u05e8",
  Cancel: "\u05d1\u05d9\u05d8\u05d5\u05dc",
  Edit: "\u05e2\u05e8\u05d9\u05db\u05d4",
  Remove: "\u05d4\u05e1\u05e8\u05d4",
  Notes: "\u05d4\u05e2\u05e8\u05d5\u05ea",
  Flights: "\u05d8\u05d9\u05e1\u05d5\u05ea",
  Lodging: "\u05dc\u05d9\u05e0\u05d4",
  Activities: "\u05e4\u05e2\u05d9\u05dc\u05d5\u05d9\u05d5\u05ea",
  "Packing checklist": "\u05e8\u05e9\u05d9\u05de\u05ea \u05d0\u05e8\u05d9\u05d6\u05d4",
  "← Back to all itineraries": "← \u05d7\u05d6\u05e8\u05d4 \u05dc\u05db\u05dc \u05d4\u05de\u05e1\u05dc\u05d5\u05dc\u05d9\u05dd",
};

function translateTree(root: ParentNode, dict: Record<string, string>) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  for (const node of nodes) {
    const raw = node.nodeValue ?? "";
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const hit = dict[trimmed];
    if (hit) node.nodeValue = raw.replace(trimmed, hit);
    else if (trimmed.endsWith("· Editing")) {
      const suffix = dict["· Editing"];
      if (suffix) node.nodeValue = raw.replace("· Editing", suffix);
    }
  }
  for (const el of Array.from(root.querySelectorAll("[placeholder],[aria-label],[title]"))) {
    for (const attr of ["placeholder", "aria-label", "title"]) {
      const value = el.getAttribute(attr);
      if (value && dict[value]) el.setAttribute(attr, dict[value]);
    }
  }
}

/** Translate planner chrome for ?lang=es and ?lang=he without changing stored trip text that is not a known label. */
export default function PlannerLang({ lang }: { lang: "en" | "es" | "he" }) {
  useEffect(() => {
    if (lang === "en") return;
    const dict = lang === "es" ? ES : HE;
    const root = document.querySelector(".itinerary-planner") ?? document.body;
    const run = () => translateTree(root, dict);
    run();
    const observer = new MutationObserver(run);
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [lang]);
  return null;
}
