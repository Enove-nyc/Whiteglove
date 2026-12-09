const en = {
  start: "Start voice call", join: "Join call", accept: "Accept call", decline: "Decline", end: "End call", incoming: "Incoming trip call",
  ringing: "Waiting for someone to join…", active: "Voice call connected", busy: "This call is no longer available.",
  microphone: "Allow microphone access to join the call.", unavailable: "Calls are unavailable right now.",
  failed: "Couldn’t connect. Try again.", working: "Connecting…",
  notificationTitle: "White Glove Itineraries", notificationBody: "Trip voice call in progress",
} as const;
type Copy = Record<keyof typeof en, string>;
const es: Copy = {
  start: "Iniciar llamada de voz", join: "Unirse a la llamada", accept: "Aceptar llamada", decline: "Rechazar", end: "Finalizar llamada", incoming: "Llamada entrante del viaje",
  ringing: "Esperando a que alguien se una…", active: "Llamada de voz conectada", busy: "Esta llamada ya no está disponible.",
  microphone: "Permita el acceso al micrófono para unirse a la llamada.", unavailable: "Las llamadas no están disponibles en este momento.",
  failed: "No se pudo conectar. Inténtelo de nuevo.", working: "Conectando…",
  notificationTitle: "White Glove Itineraries", notificationBody: "Llamada de voz del viaje en curso",
};
const he: Copy = {
  start: "התחלת שיחה קולית", join: "הצטרפות לשיחה", accept: "מענה לשיחה", decline: "דחייה", end: "סיום שיחה", incoming: "שיחה נכנסת מהטיול",
  ringing: "ממתינים להצטרפות לשיחה…", active: "השיחה הקולית מחוברת", busy: "השיחה כבר לא זמינה.",
  microphone: "יש לאפשר גישה למיקרופון כדי להצטרף לשיחה.", unavailable: "שיחות אינן זמינות כרגע.",
  failed: "לא ניתן להתחבר. נסו שוב.", working: "מתחברים…",
  notificationTitle: "White Glove Itineraries", notificationBody: "שיחה קולית של הטיול מתנהלת",
};
export function callCopy(locale: string): Copy {
  const lang = locale.toLowerCase().split(/[-_]/)[0];
  return lang === "es" ? es : lang === "he" || lang === "iw" ? he : en;
}
