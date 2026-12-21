/**
 * The "Who are you?" trip door (/t/<door>/who and /i/<share>/who) in the language the trip link asked for
 * (?lang=es or ?lang=he). English is unchanged. Wording follows the trip app (Back: "Atrás" / "חזרה").
 * "Organizer" is the person who set up the trip, the same word the English messages use.
 */
export type WhoLang = "en" | "es" | "he";

export function whoLang(lang: unknown): WhoLang {
  return lang === "es" || lang === "he" ? lang : "en";
}

type WhoCopy = {
  back: string;
  yourTrip: string;
  whoAreYou: string;
  loading: string;
  notActive: string;
  codeFor: (firstName: string) => string;
  yourCode: string;
  openTrip: string;
  opening: string;
  notRecognized: string;
  helper: string;
  notName: (firstName: string) => string;
  haveAccount: string;
  signInEmail: string;
  instead: string;
  openAnotherLink: string;
  errors: Record<string, string>;
  tooManyMinutes: (n: number) => string;
  tooManyHours: (n: number) => string;
};

export const WHO_COPY: Record<WhoLang, WhoCopy> = {
  en: {
    back: "Back",
    yourTrip: "Your trip",
    whoAreYou: "Who are you?",
    loading: "Loading…",
    notActive: "This trip link is not active.",
    codeFor: (n) => `${n}, enter your personal code`,
    yourCode: "Your personal code",
    openTrip: "Open my trip",
    opening: "Opening…",
    notRecognized: "That code was not recognized.",
    helper: "The organizer gave each traveler their own code. It keeps you as the same person in the trip chat on every device.",
    notName: (n) => `Not ${n}?`,
    haveAccount: "Have an account?",
    signInEmail: "Sign in with your email",
    instead: " instead.",
    openAnotherLink: "Open a different trip link",
    errors: {},
    tooManyMinutes: (n) => `Too many attempts. Try again in ${n} minute${n === 1 ? "" : "s"}.`,
    tooManyHours: (n) => `Too many attempts. Try again in about ${n} hour${n === 1 ? "" : "s"}.`,
  },
  es: {
    back: "Atrás",
    yourTrip: "Su viaje",
    whoAreYou: "¿Quién es usted?",
    loading: "Cargando…",
    notActive: "Este enlace del viaje no está activo.",
    codeFor: (n) => `${n}, ingrese su código personal`,
    yourCode: "Su código personal",
    openTrip: "Abrir mi viaje",
    opening: "Abriendo…",
    notRecognized: "No se reconoció ese código.",
    helper: "El organizador le dio a cada viajero su propio código. Así usted sigue siendo la misma persona en el chat del viaje en todos sus dispositivos.",
    notName: (n) => `¿No es ${n}?`,
    haveAccount: "¿Tiene una cuenta?",
    signInEmail: "Inicie sesión con su correo electrónico",
    instead: ".",
    openAnotherLink: "Abrir otro enlace de viaje",
    errors: {
      "That code doesn't match this trip. Check it, or ask the organizer.": "Ese código no corresponde a este viaje. Revíselo o pregúntele al organizador.",
      "That code was replaced. Ask the organizer for your current code.": "Ese código fue reemplazado. Pídale al organizador su código actual.",
      "Your personal code was replaced. Enter your new code.": "Su código personal fue reemplazado. Ingrese su código nuevo.",
      "This traveler's access was removed. Ask the organizer.": "Se quitó el acceso de este viajero. Pregúntele al organizador.",
      "Enter the 10-character personal code.": "Ingrese el código personal de 10 caracteres.",
      "Enter your personal code.": "Ingrese su código personal.",
      "Your trip could not be opened. Please try again.": "No se pudo abrir su viaje. Inténtelo de nuevo.",
      "Please try again in a moment.": "Inténtelo de nuevo en un momento.",
      "Please try again.": "Inténtelo de nuevo.",
      "Please open the trip again.": "Abra el viaje de nuevo.",
      "Open your trip link again.": "Abra de nuevo el enlace de su viaje.",
      "This trip link is not active.": "Este enlace del viaje no está activo.",
      "Not available.": "No disponible.",
      "Choose which trip to open.": "Elija qué viaje abrir.",
      "Those details do not match our records.": "Esos datos no coinciden con nuestros registros.",
      "That code was not recognized.": "No se reconoció ese código.",
    },
    tooManyMinutes: (n) => `Demasiados intentos. Inténtelo de nuevo en ${n} minuto${n === 1 ? "" : "s"}.`,
    tooManyHours: (n) => `Demasiados intentos. Inténtelo de nuevo en aproximadamente ${n} hora${n === 1 ? "" : "s"}.`,
  },
  he: {
    back: "חזרה",
    yourTrip: "הטיול שלכם",
    whoAreYou: "מי אתם?",
    loading: "טוען…",
    notActive: "הקישור לטיול הזה לא פעיל.",
    codeFor: (n) => `${n}, הזינו את הקוד האישי שלכם`,
    yourCode: "הקוד האישי שלכם",
    openTrip: "פתיחת הטיול שלי",
    opening: "פותח…",
    notRecognized: "הקוד הזה לא זוהה.",
    helper: "המארגן נתן לכל נוסע קוד משלו. כך תישארו אותו אדם בצ׳אט של הטיול בכל המכשירים.",
    notName: (n) => `לא ${n}?`,
    haveAccount: "יש לכם חשבון?",
    signInEmail: "היכנסו עם האימייל שלכם",
    instead: " במקום זאת.",
    openAnotherLink: "פתיחת קישור לטיול אחר",
    errors: {
      "That code doesn't match this trip. Check it, or ask the organizer.": "הקוד הזה לא מתאים לטיול הזה. בדקו אותו, או פנו למארגן.",
      "That code was replaced. Ask the organizer for your current code.": "הקוד הזה הוחלף. בקשו מהמארגן את הקוד הנוכחי שלכם.",
      "Your personal code was replaced. Enter your new code.": "הקוד האישי שלכם הוחלף. הזינו את הקוד החדש.",
      "This traveler's access was removed. Ask the organizer.": "הגישה של הנוסע הזה הוסרה. פנו למארגן.",
      "Enter the 10-character personal code.": "הזינו את הקוד האישי בן 10 התווים.",
      "Enter your personal code.": "הזינו את הקוד האישי שלכם.",
      "Your trip could not be opened. Please try again.": "לא הצלחנו לפתוח את הטיול שלכם. נסו שוב.",
      "Please try again in a moment.": "נסו שוב בעוד רגע.",
      "Please try again.": "נסו שוב.",
      "Please open the trip again.": "פתחו את הטיול שוב.",
      "Open your trip link again.": "פתחו שוב את הקישור לטיול שלכם.",
      "This trip link is not active.": "הקישור לטיול הזה לא פעיל.",
      "Not available.": "לא זמין.",
      "Choose which trip to open.": "בחרו איזה טיול לפתוח.",
      "Those details do not match our records.": "הפרטים האלה לא תואמים את הרשומות שלנו.",
      "That code was not recognized.": "הקוד הזה לא זוהה.",
    },
    tooManyMinutes: (n) => `יותר מדי ניסיונות. נסו שוב בעוד ${n === 1 ? "דקה" : n === 2 ? "שתי דקות" : n + " דקות"}.`,
    tooManyHours: (n) => `יותר מדי ניסיונות. נסו שוב בעוד כ-${n === 1 ? "שעה" : n === 2 ? "שעתיים" : n + " שעות"}.`,
  },
};

/** Translates a server message for the door. English, and any message without a translation, is shown as sent. */
export function whoError(message: string, lang: WhoLang): string {
  if (lang === "en") return message;
  const c = WHO_COPY[lang];
  const known = c.errors[message];
  if (known) return known;
  let m = /^Too many attempts\. Try again in (\d+) minutes?\.$/.exec(message);
  if (m) return c.tooManyMinutes(Number(m[1]));
  m = /^Too many attempts\. Try again in about (\d+) hours?\.$/.exec(message);
  if (m) return c.tooManyHours(Number(m[1]));
  return message;
}
