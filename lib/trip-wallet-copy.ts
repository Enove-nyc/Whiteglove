import { localizeFlightLabel } from "@/lib/schedule-times";
/**
 * Wallet, packing checklist, updates and date copy for the trip page in EN/ES/HE.
 * Kept in lib/ as data (the Hebrew lives here, not in components). App 2.0.5 strings are used where the app has them:
 * wallet.group.flights, updates.caughtUp, offline.lastSync, pp.remove, tab names. The personal wallet, packing list and
 * trip-plans shortcut exist only on the web, so those are written to match the app's wording and tone.
 */
import { TRIP_COPY, type CallLang } from "@/lib/trip-page-copy";
import { PUBLIC_LANG_COPY } from "@/lib/public-lang-copy";

export type WalletCopy = {
  title: string; subtitle: string; readiness: string; readinessInfo: string; syncedAt: string; noSync: string; docsKept: string; saveTickets: string; emptyTrip: string; emptyShared: string;
  groups: Record<string, string>; call: string; directions: string; confirmation: string; askAbout: string; openItinerary: string; lands: string; nextDay: string; when: string; where: string; onFoot: string; kindsOfStop: Record<string, string>; kindStay: string; kindFlight: string; kindActivity: string; landAt: string; checkInAt: string; openDay: string; refNote: string; walkFrom: string; nothingScheduled: string; nothingPlanned: string; refWord: string; confWord: string; booked: string; whereStaying: string;
  personal: string; addDoc: string; removeNamed: string; offlineSave: string; offlineSaved: string; working: string; refresh: string; descAccount: string; descDevice: string; logIn: string; logInTail: string; docType: string; kinds: Record<string, string>;
  add: string; chooseFile: string; saving: string; checking: string; find: string; findPh: string; noMatch: string; savedAccount: string; onDevice: string; availableOffline: string;
  remove: string; removeQ: string; removeFile: string; keepIt: string; nothing: string; opening: string;
  errOpen: string; errAccount: string; errSaved: string; errRemove: string; savedDeviceProblem: string; noAccountSave: string; pdfOffline: string; savedBoth: string; savedDevice: string;
  close: string; pageOf: string; prev: string; next: string; original: string; fit: string; larger: string; saveCopy: string; openingDoc: string; pdfFail: string; pdfViewerMissing: string; pageLabel: string;
  packing: string; packingSample: string; packingPersonal: string; packingShared: string; packingSynced: string; packingSyncing: string; packingPending: string; packingError: string; packingReset: string; packingYours: string; packingAddPh: string; packingAdd: string; packingRename: string; packingSave: string; packingCancel: string; packingDelete: string; packingLimit: string; packingActionError: string;
  openUpdates: string; refreshItinerary: string; lastSynced: string; readNew: string; caughtUp: string; caughtUpBody: string; caughtUpSample: string; viewTitle: string; newLabel: string; changes: string;
  suggestPlans: string; editShared: string; completeDetails: string; viewBalance: string; utc: string;
};

export const WALLET_COPY: Record<CallLang, WalletCopy> = {
  en: {
    title: "Trip documents", subtitle: "Boarding passes, tickets and confirmations", readiness: "Offline readiness", readinessInfo: "About offline readiness", syncedAt: "Synced {time}", noSync: "Not synced yet",
    docsKept: "{kept} of {total} saved offline",
    saveTickets: "Save tickets before going offline. Your personal wallet files are listed separately. Private files are visible only to you.",
    emptyTrip: "Your boarding passes, tickets, and confirmations will appear here when they’re added.", emptyShared: "Flights, stays, and reservations appear here as they are added to the trip.",
    groups: { "Flights": "Flights", "Where you are staying": "Where you are staying", "Held for you": "Held for you" }, call: "Call", directions: "Directions", confirmation: "Confirmation", askAbout: "Ask about", openItinerary: "Open itinerary", lands: "Lands", nextDay: "next day", when: "When", where: "Where", onFoot: "On foot", kindsOfStop: { travel: "Travel", sight: "On foot", meal: "Eating", rest: "Nothing planned", shabbos: "Shabbos" }, landAt: "Land at {place}", checkInAt: "Check in · {name}", openDay: "An open day", refNote: "Reference {ref}.", walkFrom: "{prefix}{n} min from the last stop", nothingScheduled: "Nothing scheduled.", nothingPlanned: "Nothing planned yet.", refWord: "ref", confWord: "conf", booked: "booked", whereStaying: "Where you are staying",
    personal: "My travel documents", addDoc: "Add a document", removeNamed: "Remove {name}", offlineSave: "Save for offline", offlineSaved: "Saved offline. Tap to remove the offline copy.", working: "Working…", refresh: "Refresh", descAccount: "Private. Saved here and in your account.",
    descDevice: "Private. Saved on this device.", logIn: "Log in", logInTail: " to save them to your account.", docType: "Document type",
    kinds: { "Boarding pass": "Boarding pass", "Hotel confirmation": "Hotel confirmation", "Entry ticket": "Entry ticket", "Other travel document": "Other travel document" },
    add: "Add a PDF or photo · up to 15 MB", chooseFile: "Choose a file", saving: "Saving changes…", checking: "Checking your wallet…", find: "Find a personal document", findPh: "File name or document type", noMatch: "No matching personal documents.",
    savedAccount: "Saved to account", onDevice: "On this device", availableOffline: "Available offline", remove: "Remove", removeQ: "Remove this file from your wallet?", removeFile: "Remove file", keepIt: "Keep it", nothing: "Nothing saved yet.", opening: "Opening your wallet…",
    errOpen: "This device’s wallet could not be opened. Try again with device storage enabled.", errAccount: "The file was not saved to your account.", errSaved: "The file was not saved.", errRemove: "The file could not be removed. Please try again.",
    savedDeviceProblem: "Saved on this device. {problem}", noAccountSave: "It was not saved to your account.", pdfOffline: "Saved on this device. Open it once with a connection to prepare the PDF viewer for offline use.",
    savedBoth: "Saved on this device and to your account. You can open it without a connection.", savedDevice: "Saved on this device. You can open it without a connection.",
    close: "Close document", pageOf: "Page {n} of {total}", prev: "Previous", next: "Next", original: "Original image", fit: "Fit to screen", larger: "View larger", saveCopy: "Save a copy", openingDoc: "Opening your document…",
    pdfFail: "This PDF could not be displayed. Keep the original file available too.", pdfViewerMissing: "The PDF viewer is not available offline yet.", pageLabel: "Document page {n}",
    packingShared: "Your own checklist. Only you see it, and it stays the same in the travel app and on the website.", packingSynced: "Synced with the travel app.", packingSyncing: "Syncing…", packingPending: "Saved on this device. It will sync when you’re back online.", 
    packing: "My packing checklist", packingSample: "Try this sample checklist.", packingPersonal: "Personal checklist saved on this device. It is not shared or synced to other devices.", packingError: "This device could not save your checklist.", packingReset: "Reset checklist", packingYours: "Your items", packingAddPh: "Add an item (e.g. charger)", packingAdd: "Add", packingRename: "Rename", packingSave: "Save", packingCancel: "Cancel", packingDelete: "Delete", packingLimit: "Up to 100 personal items.", packingActionError: "Could not save that change. Try again.",
    openUpdates: "Open Updates to see changes when connected. Push notifications are available on supported individual invitations.", refreshItinerary: "Refresh itinerary", lastSynced: "Last synced {time}", readNew: "Read your new message",
    caughtUp: "You’re all caught up", caughtUpBody: "Changes to your trip and new messages will appear here.", caughtUpSample: "On a real trip, changes and reminders appear here. This sample does not send notifications.", viewTitle: "View {title}", newLabel: "New", changes: "Changes",
    suggestPlans: "Suggest an activity in Trip plans", editShared: "Edit shared plans", completeDetails: "Complete traveler details", viewBalance: "View trip balance", utc: "UTC", kindStay: "Stay", kindFlight: "Flight", kindActivity: "Activity",
  },
  es: {
    title: "Documentos del viaje", subtitle: "Pases de abordar, boletos y confirmaciones", readiness: "Preparado para usar sin conexión", readinessInfo: "Más sobre el uso sin conexión", syncedAt: "Sincronizado {time}", noSync: "Sin sincronizar todavía",
    docsKept: "{kept} de {total} guardados",
    saveTickets: "Guarde los boletos antes de quedarse sin conexión. Los archivos de su billetera personal aparecen por separado. Los archivos privados solo los ve usted.",
    emptyTrip: "Sus pases de abordar, boletos y confirmaciones aparecerán aquí cuando se agreguen.", emptyShared: "Los vuelos, alojamientos y reservas aparecerán aquí a medida que se agreguen al viaje.",
    groups: { "Flights": "Vuelos", "Where you are staying": "Dónde se hospeda", "Held for you": "Reservado para usted" }, call: "Llamar", directions: "Indicaciones", confirmation: "Confirmación", askAbout: "Preguntar sobre", openItinerary: "Abrir itinerario", lands: "Aterriza", nextDay: "al día siguiente", when: "Cuándo", where: "Dónde", onFoot: "A pie", kindsOfStop: { travel: "Viaje", sight: "A pie", meal: "Comida", rest: "Nada planeado", shabbos: "Shabat" }, landAt: "Aterrizaje en {place}", checkInAt: "Entrada · {name}", openDay: "Día libre", refNote: "Referencia {ref}.", walkFrom: "{prefix}{n} min desde la última parada", nothingScheduled: "No hay nada programado.", nothingPlanned: "Todavía no hay nada planeado.", refWord: "ref.", confWord: "conf.", booked: "reservado", whereStaying: "Dónde se hospeda",
    personal: "Mis documentos de viaje", addDoc: "Agregar un documento", removeNamed: "Quitar {name}", offlineSave: "Guardar sin conexión", offlineSaved: "Guardado sin conexión. Toque para quitar la copia sin conexión.", working: "Trabajando…", refresh: "Actualizar", descAccount: "Privado. Guardado aquí y en su cuenta.",
    descDevice: "Privado. Guardado en este dispositivo.", logIn: "Inicie sesión", logInTail: " para guardarlos en su cuenta.", docType: "Tipo de documento",
    kinds: { "Boarding pass": "Pase de abordar", "Hotel confirmation": "Confirmación de hotel", "Entry ticket": "Entrada", "Other travel document": "Otro documento de viaje" },
    add: "Agregar un PDF o una foto · hasta 15 MB", chooseFile: "Elegir un archivo", saving: "Guardando los cambios…", checking: "Revisando su billetera…", find: "Buscar un documento personal", findPh: "Nombre del archivo o tipo de documento", noMatch: "No hay documentos personales que coincidan.",
    savedAccount: "Guardado en la cuenta", onDevice: "En este dispositivo", availableOffline: "Disponible sin conexión", remove: "Quitar", removeQ: "¿Quitar este archivo de su billetera?", removeFile: "Quitar el archivo", keepIt: "Conservarlo", nothing: "Todavía no hay nada guardado.", opening: "Abriendo su billetera…",
    errOpen: "No se pudo abrir la billetera de este dispositivo. Inténtelo de nuevo con el almacenamiento del dispositivo activado.", errAccount: "El archivo no se guardó en su cuenta.", errSaved: "El archivo no se guardó.", errRemove: "No se pudo quitar el archivo. Inténtelo de nuevo.",
    savedDeviceProblem: "Guardado en este dispositivo. {problem}", noAccountSave: "No se guardó en su cuenta.", pdfOffline: "Guardado en este dispositivo. Ábralo una vez con conexión para preparar el visor de PDF para usarlo sin conexión.",
    savedBoth: "Guardado en este dispositivo y en su cuenta. Puede abrirlo sin conexión.", savedDevice: "Guardado en este dispositivo. Puede abrirlo sin conexión.",
    close: "Cerrar el documento", pageOf: "Página {n} de {total}", prev: "Anterior", next: "Siguiente", original: "Imagen original", fit: "Ajustar a la pantalla", larger: "Ver más grande", saveCopy: "Guardar una copia", openingDoc: "Abriendo su documento…",
    pdfFail: "No se pudo mostrar este PDF. Conserve también el archivo original.", pdfViewerMissing: "El visor de PDF todavía no está disponible sin conexión.", pageLabel: "Página {n} del documento",
    packingShared: "Su propia lista. Solo usted la ve, y es la misma en la app de viaje y en el sitio web.", packingSynced: "Sincronizada con la app de viaje.", packingSyncing: "Sincronizando…", packingPending: "Guardada en este dispositivo. Se sincronizará cuando vuelva a tener conexión.", 
    packing: "Mi lista de equipaje", packingSample: "Pruebe esta lista de ejemplo.", packingPersonal: "Lista personal guardada en este dispositivo. No se comparte ni se sincroniza con otros dispositivos.", packingError: "Este dispositivo no pudo guardar su lista.", packingReset: "Restablecer la lista", packingYours: "Sus artículos", packingAddPh: "Añada un artículo (ej. cargador)", packingAdd: "Añadir", packingRename: "Renombrar", packingSave: "Guardar", packingCancel: "Cancelar", packingDelete: "Eliminar", packingLimit: "Hasta 100 artículos personales.", packingActionError: "No se pudo guardar ese cambio. Inténtelo de nuevo.",
    openUpdates: "Abra Novedades para ver los cambios cuando tenga conexión. Las notificaciones push están disponibles con invitaciones individuales compatibles.", refreshItinerary: "Actualizar el itinerario", lastSynced: "Última sincronización: {time}", readNew: "Leer su mensaje nuevo",
    caughtUp: "Está al día", caughtUpBody: "Los cambios en su viaje y los mensajes nuevos aparecerán aquí.", caughtUpSample: "En un viaje real, los cambios y recordatorios aparecen aquí. Este ejemplo no envía notificaciones.", viewTitle: "Ver {title}", newLabel: "Nuevo", changes: "Cambios",
    suggestPlans: "Sugerir una actividad en Planes del viaje", editShared: "Editar los planes compartidos", completeDetails: "Completar los datos del viajero", viewBalance: "Ver el saldo del viaje", utc: "UTC", kindStay: "Registro en el hotel", kindFlight: "Vuelo", kindActivity: "Actividad",
  },
  he: {
    title: "מסמכי הטיול", subtitle: "כרטיסי עלייה למטוס, כרטיסים ואישורי הזמנה", readiness: "מוכנות לשימוש בלי חיבור", readinessInfo: "מידע על שימוש בלי חיבור", syncedAt: "סונכרן {time}", noSync: "עדיין לא סונכרן",
    docsKept: "נשמרו ללא חיבור: {kept} מתוך {total}",
    saveTickets: "שמרו את הכרטיסים לפני שיוצאים לדרך בלי חיבור. קבצי הארנק האישי שלכם מופיעים בנפרד. קבצים פרטיים גלויים רק לכם.",
    emptyTrip: "כרטיסי העלייה למטוס, הכרטיסים והאישורים שלכם יופיעו כאן כשיתווספו.", emptyShared: "טיסות, מקומות לינה והזמנות יופיעו כאן כשיתווספו לטיול.",
    groups: { "Flights": "טיסות", "Where you are staying": "איפה שוהים", "Held for you": "שמור עבורכם" }, call: "התקשרות", directions: "הוראות הגעה", confirmation: "אישור ההזמנה", askAbout: "שאלו על זה", openItinerary: "פתח מסלול", lands: "נוחתת", nextDay: "למחרת", when: "מתי", where: "איפה", onFoot: "ברגל", kindsOfStop: { travel: "נסיעה", sight: "ברגל", meal: "אוכל", rest: "לא מתוכנן דבר", shabbos: "שבת" }, landAt: "נחיתה ב{place}", checkInAt: "צ׳ק־אין · {name}", openDay: "יום פנוי", refNote: "אסמכתה {ref}.", walkFrom: "{prefix}{n} דק׳ מהעצירה הקודמת", nothingScheduled: "לא מתוכנן דבר.", nothingPlanned: "עדיין לא מתוכנן דבר.", refWord: "אסמכתה", confWord: "אישור", booked: "הוזמן", whereStaying: "איפה שוהים",
    personal: "מסמכי הנסיעה שלי", addDoc: "הוספת מסמך", removeNamed: "הסרת {name}", offlineSave: "שמירה לשימוש ללא חיבור", offlineSaved: "נשמר לשימוש ללא חיבור. הקישו כדי להסיר את העותק.", working: "עובד…", refresh: "רענון", descAccount: "פרטיים. נשמרים כאן ובחשבון שלכם.",
    descDevice: "פרטיים. נשמרים במכשיר הזה.", logIn: "התחברו", logInTail: " כדי לשמור אותם בחשבון שלכם.", docType: "סוג המסמך",
    kinds: { "Boarding pass": "כרטיס עלייה למטוס", "Hotel confirmation": "אישור הזמנת מלון", "Entry ticket": "כרטיס כניסה", "Other travel document": "מסמך נסיעה אחר" },
    add: "הוספת קובץ PDF או תמונה · עד 15MB", chooseFile: "בחירת קובץ", saving: "שומר שינויים…", checking: "בודק את הארנק שלכם…", find: "חיפוש מסמך אישי", findPh: "שם קובץ או סוג מסמך", noMatch: "לא נמצאו מסמכים אישיים תואמים.",
    savedAccount: "נשמר בחשבון", onDevice: "במכשיר הזה", availableOffline: "זמין בלי חיבור", remove: "הסרה", removeQ: "להסיר את הקובץ הזה מהארנק שלכם?", removeFile: "הסרת הקובץ", keepIt: "להשאיר אותו", nothing: "עדיין לא נשמר דבר.", opening: "פותח את הארנק שלכם…",
    errOpen: "לא ניתן היה לפתוח את הארנק במכשיר הזה. נסו שוב כשהאחסון במכשיר מופעל.", errAccount: "הקובץ לא נשמר בחשבון שלכם.", errSaved: "הקובץ לא נשמר.", errRemove: "לא ניתן היה להסיר את הקובץ. נסו שוב.",
    savedDeviceProblem: "נשמר במכשיר הזה. {problem}", noAccountSave: "הוא לא נשמר בחשבון שלכם.", pdfOffline: "נשמר במכשיר הזה. פתחו אותו פעם אחת כשיש חיבור כדי להכין את הצופה ל-PDF לשימוש בלי חיבור.",
    savedBoth: "נשמר במכשיר הזה ובחשבון שלכם. אפשר לפתוח אותו בלי חיבור.", savedDevice: "נשמר במכשיר הזה. אפשר לפתוח אותו בלי חיבור.",
    close: "סגירת המסמך", pageOf: "עמוד {n} מתוך {total}", prev: "הקודם", next: "הבא", original: "התמונה המקורית", fit: "התאמה למסך", larger: "הגדלה", saveCopy: "שמירת עותק", openingDoc: "פותח את המסמך שלכם…",
    pdfFail: "לא ניתן להציג את ה-PDF הזה. כדאי לשמור גם את הקובץ המקורי.", pdfViewerMissing: "הצופה ב-PDF עדיין לא זמין בלי חיבור.", pageLabel: "עמוד {n} במסמך",
    packingShared: "הרשימה האישית שלכם. רק אתם רואים אותה, והיא זהה באפליקציית הטיול ובאתר.", packingSynced: "מסונכרן עם אפליקציית הטיול.", packingSyncing: "מסנכרן…", packingPending: "נשמר במכשיר הזה. יסונכרן כשהחיבור יחזור.", 
    packing: "רשימת האריזה שלי", packingSample: "נסו את רשימת הדוגמה הזו.", packingPersonal: "רשימה אישית שנשמרת במכשיר הזה. היא לא משותפת ולא מסונכרנת עם מכשירים אחרים.", packingError: "המכשיר הזה לא הצליח לשמור את הרשימה שלכם.", packingReset: "איפוס הרשימה", packingYours: "הפריטים שלכם", packingAddPh: "הוסיפו פריט (למשל מטען)", packingAdd: "הוספה", packingRename: "שינוי שם", packingSave: "שמירה", packingCancel: "ביטול", packingDelete: "מחיקה", packingLimit: "עד 100 פריטים אישיים.", packingActionError: "לא הצלחנו לשמור את השינוי. נסו שוב.",
    openUpdates: "פתחו את העדכונים כדי לראות שינויים כשיש חיבור. התראות דחיפה זמינות בהזמנות אישיות נתמכות.", refreshItinerary: "רענון המסלול", lastSynced: "סנכרון אחרון: {time}", readNew: "קריאת ההודעה החדשה שלכם",
    caughtUp: "אין עדכונים חדשים", caughtUpBody: "שינויים בטיול והודעות חדשות יופיעו כאן.", caughtUpSample: "בטיול אמיתי, שינויים ותזכורות יופיעו כאן. הדוגמה הזו לא שולחת התראות.", viewTitle: "הצגת {title}", newLabel: "חדש", changes: "שינויים",
    suggestPlans: "הצעת פעילות בתוכניות הטיול", editShared: "עריכת התוכניות המשותפות", completeDetails: "השלמת פרטי הנוסע", viewBalance: "הצגת יתרת הטיול", utc: "UTC", kindStay: "צ׳ק־אין במלון", kindFlight: "טיסה", kindActivity: "פעילות",
  },
};

export type PackingCopy = { categories: Record<string, string>; items: Record<string, string> };
export const PACKING_COPY: Record<"es" | "he", PackingCopy> = {
  es: {
    categories: { "Documents": "Documentos", "Electronics": "Electrónica", "Health and toiletries": "Salud y aseo", "Clothing": "Ropa", "Food and drink": "Comida y bebida" },
    items: {
      "b-passport": "Pasaporte y una foto del mismo guardada por separado", "b-visa": "Visa o permiso de entrada, si el país lo exige", "b-tickets": "Confirmaciones de vuelos y hoteles", "b-insurance": "Datos del seguro de viaje",
      "b-cards": "Una segunda tarjeta de pago, guardada aparte de la primera", "b-licence": "Licencia de conducir, si va a alquilar un auto", "b-cash": "Un poco de moneda local para el primer día",
      "b-adapter": "Adaptador de enchufe para el país al que va", "b-powerbank": "Batería externa, en el equipaje de mano", "b-cables": "Cables de carga para todo lo que lleve", "b-headphones": "Audífonos",
      "b-meds": "Medicamentos, en su empaque original", "b-firstaid": "Botiquín pequeño", "b-sunscreen": "Protector solar", "b-toiletries": "Artículos de aseo en tamaño de viaje",
      "b-weather": "Una capa extra para el clima de su destino", "b-walking": "Zapatos cómodos para caminar", "b-smart": "Un atuendo más formal", "b-laundry": "Una bolsa para la ropa sucia",
      "b-snacks": "Bocadillos para el viaje", "b-bottle": "Botella de agua rellenable, vacía al pasar por seguridad",
    },
  },
  he: {
    categories: { "Documents": "מסמכים", "Electronics": "אלקטרוניקה", "Health and toiletries": "בריאות והיגיינה", "Clothing": "ביגוד", "Food and drink": "אוכל ושתייה" },
    items: {
      "b-passport": "דרכון, ותמונה שלו שמורה בנפרד", "b-visa": "ויזה או אישור כניסה, אם המדינה דורשת", "b-tickets": "אישורי טיסה ומלון", "b-insurance": "פרטי ביטוח נסיעות",
      "b-cards": "כרטיס תשלום שני, ארוז בנפרד מהראשון", "b-licence": "רישיון נהיגה, אם שוכרים רכב", "b-cash": "קצת מטבע מקומי ליום הראשון",
      "b-adapter": "מתאם לשקע של המדינה שנוסעים אליה", "b-powerbank": "סוללה ניידת, בתיק היד", "b-cables": "כבלי טעינה לכל מה שלוקחים", "b-headphones": "אוזניות",
      "b-meds": "תרופות, באריזה המקורית", "b-firstaid": "ערכת עזרה ראשונה קטנה", "b-sunscreen": "קרם הגנה", "b-toiletries": "מוצרי היגיינה בגודל לנסיעות",
      "b-weather": "שכבת לבוש מתאימה למזג האוויר ביעד", "b-walking": "נעלי הליכה נוחות", "b-smart": "תלבושת אחת אלגנטית יותר", "b-laundry": "שקית לכביסה",
      "b-snacks": "חטיפים לדרך", "b-bottle": "בקבוק מים רב-פעמי, ריק בבדיקה הביטחונית",
    },
  },
};

const localeOf = (lang: CallLang) => TRIP_COPY[lang].locale;

/** Local-time stamp for a message or alert: "Dec 13, 2:10 PM" in English, "13 dic, 14:10" in Spanish, "13 בדצמ׳, 14:10" in Hebrew. */
export function formatStamp(iso: string, lang: CallLang): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat(lang === "en" ? "en-US" : localeOf(lang), { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", ...(lang === "en" ? { hour12: true } : {}) }).format(d);
}

/** The viewer's own IANA time zone, from Intl ("America/New_York"); "UTC" when the runtime cannot say. */
export function viewerZone(): string {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; }
}

/** A sync time in the viewer's own time zone (local=true) or, for the first paint on the server, in UTC, followed by the friendly zone name in every language ("Dec 14, 2026, 5:42 PM Eastern Time"). */
export function formatSync(iso: string, lang: CallLang, local: boolean): string {
  const d = new Date(/(?:Z|[+-]\d\d:?\d\d)$/i.test(iso) || !/T/.test(iso) ? iso : iso + "Z");
  if (Number.isNaN(d.getTime())) return "";
  const locale = lang === "en" ? "en-US" : localeOf(lang);
  return new Intl.DateTimeFormat(locale, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", ...(lang === "en" ? { hour12: true } : {}), ...(local ? {} : { timeZone: "UTC" }) }).format(d) + " " + zoneName(local ? viewerZone() : "UTC", lang);
}

/**
 * A short sync time without the zone name ("5:12 PM" today, "Dec 14, 5:12 PM" another day, with the year only when it is
 * not this year). It is the viewer's own time, so the zone adds nothing. The server's first paint (local=false) is only a
 * UTC placeholder with no zone label: LocalTime keeps it invisible until the browser switches to local time.
 */
export function formatSyncShort(iso: string, lang: CallLang, local: boolean, now: Date = new Date()): string {
  const d = new Date(/(?:Z|[+-]\d\d:?\d\d)$/i.test(iso) || !/T/.test(iso) ? iso : iso + "Z");
  if (Number.isNaN(d.getTime())) return "";
  const locale = lang === "en" ? "en-US" : localeOf(lang);
  const clock: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit", ...(lang === "en" ? { hour12: true } : {}) };
  if (!local) return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", ...clock, timeZone: "UTC" }).format(d);
  const day = (x: Date) => new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(x);
  if (day(d) === day(now)) return new Intl.DateTimeFormat(locale, clock).format(d);
  return new Intl.DateTimeFormat(locale, { ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" as const } : {}), month: "short", day: "numeric", ...clock }).format(d);
}

const dayDate = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(iso + "T12:00:00Z") : null);

const SPACED_DASH = /[\s\u2009\u202f\u00a0]*[–\u2013-][\s\u2009\u202f\u00a0]*/g;
/** English is always American on the trip pages; Spanish and Hebrew keep their own locale. */
const fmtLocale = (lang: CallLang) => (lang === "en" ? "en-US" : localeOf(lang));
const spaced = (s: string) => s.replace(SPACED_DASH, " – ");

/**
 * The one range formatter for the trip pages: EN "June 13 – 20, 2027", ES "13 – 20 de junio de 2027", HE "13 – 20 ביוני 2027".
 * A range that crosses a month names both months in every language, and one that crosses a year names both years
 * (EN "December 28, 2026 – January 3, 2027"). Empty when the trip has no usable dates.
 */
export function formatTripRange(startISO: string | undefined, endISO: string | undefined, lang: CallLang, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "long", year: "numeric" }): string {
  const a = startISO ? dayDate(startISO) : null;
  const b = endISO ? dayDate(endISO) : null;
  if (!a || !b || Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return "";
  const f = new Intl.DateTimeFormat(fmtLocale(lang), { ...opts, timeZone: "UTC" });
  if (lang !== "he") return spaced(f.formatRange(a, b));
  // Hebrew writes a month with the prefix "ב" ("13 – 20 ביוני"). When a range crosses a month or a year, Intl drops it; put it back.
  const parts = f.formatRangeToParts(a, b);
  let out = "";
  parts.forEach((part, i) => {
    if (part.type === "month" && !out.endsWith("ב")) {
      out = out.replace(/ $/, "") + " ב";
    }
    out += part.value;
    void i;
  });
  return spaced(out);
}

/** The trip's date range for the page header: the same strings as formatTripRange. */
export function formatHeaderRange(startISO: string | undefined, endISO: string | undefined, lang: CallLang): string {
  return formatTripRange(startISO, endISO, lang);
}

/** A clock time of day, "18:30", in the page's language: English "6:30 PM" (12-hour), Spanish and Hebrew as stored (24-hour). Anything that is not HH:MM is returned unchanged. */
export function formatClock(time: string | undefined, lang: CallLang): string {
  if (!time || lang !== "en") return time ?? "";
  const m = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(time);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return time;
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? "AM" : "PM"}`;
}

/** A moment (ISO) as a clock time in the viewer's own zone: English "6:30 PM", Spanish and Hebrew in their locale. */
export function formatClockAt(iso: string, lang: CallLang): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat(fmtLocale(lang), { hour: "numeric", minute: "2-digit", ...(lang === "en" ? { hour12: true } : {}) }).format(d);
}

/** A flight's landing note "Lands 08:55" / "Lands 08:55 next day" with the time in the page's clock; other notes unchanged. */
export function formatArriveNote(note: string | undefined, lang: CallLang): string {
  if (!note) return "";
  const m = /^Lands (\d{1,2}:\d{2})( next day)?$/.exec(note);
  if (!m) return note;
  const c = WALLET_COPY[lang];
  return c.lands + " " + formatClock(m[1], lang) + (m[2] ? " " + c.nextDay : "");
}

/** A calendar date with no time zone shift, in the page's locale. */
export function formatDay(iso: string | undefined, lang: CallLang, opts: Intl.DateTimeFormatOptions): string {
  const d = iso ? dayDate(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? new Intl.DateTimeFormat(fmtLocale(lang), { ...opts, timeZone: "UTC" }).format(d) : "";
}

/** A time zone shown in plain words, never as a raw IANA id ("America/New_York") or an offset ("GMT+00:00"), following the app's zoneName (2.0.5). */
const ZONE_TAG = (lang: CallLang) => (lang === "en" ? "en-US" : localeOf(lang));
const ZONE_KNOWN: Record<string, Record<CallLang, string>> = {
  "America/New_York": { en: "Eastern Time", es: "hora oriental", he: "שעון החוף המזרחי" },
  "America/Toronto": { en: "Eastern Time", es: "hora oriental", he: "שעון החוף המזרחי" },
  "America/Chicago": { en: "Central Time", es: "hora central", he: "שעון מרכז ארה״ב" },
  "America/Denver": { en: "Mountain Time", es: "hora de las Montañas", he: "שעון ההרים" },
  "America/Phoenix": { en: "Mountain Time", es: "hora de las Montañas", he: "שעון ההרים" },
  "America/Los_Angeles": { en: "Pacific Time", es: "hora del Pacífico", he: "שעון החוף המערבי" },
  "Europe/London": { en: "United Kingdom Time", es: "hora del Reino Unido", he: "שעון בריטניה" },
  "Europe/Rome": { en: "Central European Time", es: "hora de Europa central", he: "שעון מרכז אירופה" },
  "Europe/Paris": { en: "Central European Time", es: "hora de Europa central", he: "שעון מרכז אירופה" },
  "Europe/Madrid": { en: "Central European Time", es: "hora de Europa central", he: "שעון מרכז אירופה" },
  "Asia/Jerusalem": { en: "Israel Time", es: "hora de Israel", he: "שעון ישראל" },
};
const UTC_IDS = new Set(["UTC", "Etc/UTC", "Etc/GMT", "GMT", "Etc/UCT", "Etc/Universal", "Etc/Zulu", "Etc/GMT+0", "Etc/GMT-0", "Etc/GMT0", "Zulu", "UCT", "Universal"]);
const UTC_NAME: Record<CallLang, string> = { en: "UTC", es: "hora universal", he: "שעון אוניברסלי" };
const isOffsetOnly = (s: string) => /^(GMT|UTC)[+\-−]?\d*(:\d+)?$/.test(s.replace(/[\u200E\u200F\u061C\u2066-\u2069]/g, "").trim());

export function zoneName(zone: string, lang: CallLang): string {
  if (!zone) return "";
  if (UTC_IDS.has(zone)) return UTC_NAME[lang];
  for (const style of ["longGeneric", "long"] as const) {
    try {
      const part = new Intl.DateTimeFormat(ZONE_TAG(lang), { timeZone: zone, timeZoneName: style }).formatToParts(new Date()).find(p => p.type === "timeZoneName")?.value;
      if (part && !isOffsetOnly(part) && !part.includes("/")) return part;
    } catch { /* this runtime can't name it this way */ }
  }
  return ZONE_KNOWN[zone]?.[lang] ?? (zone.split("/").pop() ?? zone).replaceAll("_", " ");
}

export type WalletWhen = { date?: string; endDate?: string; time?: string; tail?: string[] };
export type WalletRowRaw = { when?: WalletWhen; refKind?: "ref" | "conf" | "booked"; refCode?: string };

/** The row's second line in the page language, rebuilt from its raw parts (English in American formats, 12-hour times). A row without raw parts keeps the server text. */
export function walletSub(row: { sub: string } & WalletRowRaw, lang: CallLang): string {
  if (!row.when) return row.sub;
  const w = row.when;
  if (w.endDate) return formatTripRange(w.date, w.endDate, lang, { day: "numeric", month: "short" }) || row.sub;
  return [w.date ? formatDay(w.date, lang, { weekday: "short", day: "numeric", month: "short" }) : "", formatClock(w.time, lang), ...(w.tail ?? [])].filter(Boolean).join(" · ");
}

export function walletRef(row: { ref: string } & WalletRowRaw, lang: CallLang): string {
  if (lang === "en" || !row.refKind) return row.ref;
  const c = WALLET_COPY[lang];
  return row.refKind === "booked" ? c.booked : (row.refKind === "ref" ? c.refWord : c.confWord) + " " + (row.refCode ?? "");
}

const fillCopy = (text: string, values: Record<string, string>) => text.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? "");

/** Titles the site writes itself for flights, stays and open days, in the page's language. A title someone typed is returned unchanged. */
export function localizeTitle(title: string, lang: CallLang): string {
  if (lang === "en" || !title) return title;
  const c = WALLET_COPY[lang];
  let m = /^Land at (.+)$/.exec(title);
  if (m) return isolateLatin(fillCopy(c.landAt, { place: localizeFlightLabel(m[1], lang) }), lang);
  m = /^Check in · (.+)$/.exec(title);
  if (m) return isolateLatin(fillCopy(c.checkInAt, { name: m[1] === "Where you are staying" ? c.whereStaying : m[1] }), lang);
  if (title === "An open day" || title === "Free day") return isolateLatin(lang === "he" ? "יום פנוי" : "Día libre", lang);
  if (title.startsWith("Check out · ")) {
    const name = title.slice("Check out · ".length);
    const shown = (PUBLIC_LANG_COPY[lang][name] ?? name).replace(/^Un /, "un ").replace(/^Una /, "una ");
    return isolateLatin((lang === "he" ? "יציאה · " : "Salida · ") + shown, lang);
  }
  if (PUBLIC_LANG_COPY[lang][title]) return isolateLatin(PUBLIC_LANG_COPY[lang][title], lang);
  if (title === "Shabbos") return isolateLatin(c.kindsOfStop.shabbos, lang);
  return isolateLatin(localizeFlightLabel(title, lang), lang);
}

/** Notes the site writes itself (a flight reference, an empty day) and the walking line, in the page's language. Other text is returned unchanged. */
function translateSampleSentence(sentence: string, lang: CallLang): string {
  if (lang === "en") return sentence;
  const dict = PUBLIC_LANG_COPY[lang];
  return dict[sentence] ?? dict[sentence.replace(/\s+/g, " ")] ?? sentence;
}

/** Notes the site writes itself (a flight reference, an empty day) and the walking line, in the page's language. Other text is returned unchanged. */
export function localizeNote(note: string | undefined, lang: CallLang): string {
  if (!note || lang === "en") return note ?? "";
  const c = WALLET_COPY[lang];
  const m = /^Reference (.+)\.$/.exec(note);
  if (m) return isolateLatin(fillCopy(c.refNote, { ref: m[1] }), lang);
  if (note === "Nothing scheduled.") return c.nothingScheduled;
  if (note === "Nothing planned yet.") return c.nothingPlanned;
  const conflict = /^Timing conflict: estimated arrival (\d{1,2}:\d{2}), later than the (\d{1,2}:\d{2}) start\.\s*(.*)$/.exec(note);
  if (conflict) {
    const arrival = formatClock(conflict[1], lang);
    const start = formatClock(conflict[2], lang);
    const head = lang === "es"
      ? `Conflicto de horario: llegada estimada ${arrival}, después del inicio de las ${start}.`
      : `התנגשות בזמנים: הגעה משוערת ${arrival}, אחרי תחילת ${start}.`;
    const rest = conflict[3].trim();
    const tail = rest ? " " + translateSampleText(rest, lang) : "";
    return isolateLatin(head + tail, lang);
  }
  const checkin = /^Check-in time not provided\s+(.*)$/.exec(note);
  if (checkin) {
    const prefix = lang === "he" ? "שעת הצ׳ק-אין לא צוינה" : "Hora de check-in no indicada";
    return isolateLatin(prefix + " " + translateSampleText(checkin[1], lang), lang);
  }
  return isolateLatin(translateSampleText(note, lang), lang);
}

function translateSampleText(text: string, lang: CallLang): string {
  if (lang === "en" || !text) return text;
  const dict = PUBLIC_LANG_COPY[lang];
  if (dict[text]) return dict[text];
  const parts = text.split(/(?<=\.)\s+/);
  if (parts.length < 2) return translateSampleSentence(text, lang);
  return parts.map((part) => translateSampleSentence(part, lang)).join(" ");
}

/** "≈8 min from the last stop" in the page's language. */
export function localizeWalk(walk: string | undefined, lang: CallLang): string {
  if (!walk || lang === "en") return walk ?? "";
  const m = /^(≈?)(\d+) min from the last stop$/.exec(walk);
  return m ? isolateLatin(fillCopy(WALLET_COPY[lang].walkFrom, { prefix: m[1], n: m[2] }), lang) : isolateLatin(walk, lang);
}

/**
 * NAT-034 parity: in Hebrew, keep each Latin run (a name, address or title in Latin letters) in its own order,
 * including apostrophes, "&", brackets and punctuation inside it ("Place d'Armes, 78000 Versailles", "[TEST] Paris").
 * Each run is wrapped in a first-strong isolate (U+2068 ... U+2069). Text with no Hebrew, and other languages, is unchanged.
 */
const HEBREW_LETTER = /[\u0590-\u05FF]/;
const LATIN_RUN = /[[(]?[A-Za-z\u00C0-\u024F0-9](?:[A-Za-z\u00C0-\u024F0-9'’‘"“”&.,:;!?/+#@()[\]\-\u2013\u2014\u00A0°% ]*[A-Za-z\u00C0-\u024F0-9°%)\]'’"”])?/g;
export function isolateLatin(text: string | undefined, lang: CallLang): string {
  if (!text || lang !== "he" || !HEBREW_LETTER.test(text) || text.includes("\u2068")) return text ?? "";
  return text.replace(LATIN_RUN, (m) => {
    const trimmed = m.replace(/\s+$/, "");
    return "\u2068" + trimmed + "\u2069" + m.slice(trimmed.length);
  });
}

/**
 * The category shown above a detail screen's title. Stay check-ins are stored as "rest" stops, so they are told apart
 * by their lodging event; flights and landings read as flights; activities read as activities instead of "On foot".
 * Returns "" when no category fits, so the screen shows no eyebrow.
 */
export function detailKindLabel(item: { kind: string; title?: string; event?: { kind?: string } }, lang: CallLang): string {
  const c = WALLET_COPY[lang];
  if (item.event?.kind === "lodging" || /^Check in · /.test(item.title ?? "")) return c.kindStay;
  if (item.event?.kind === "flight" || item.kind === "travel") return c.kindFlight;
  if (item.event?.kind === "activity" || item.kind === "sight") return c.kindActivity;
  if (item.kind === "meal") return c.kindsOfStop.meal;
  if (item.kind === "shabbos") return c.kindsOfStop.shabbos;
  if (item.kind === "rest") return c.kindsOfStop.rest;
  return "";
}

/**
 * True when the line under a detail screen's title would repeat a detail row. It compares the raw place with the raw
 * value behind each row, never the displayed labels, which are translated ("By air" is "En avión" / "בטיסה") (P549-01).
 */
export function subtitleRepeatsRow(place: string | undefined, rows: { raw?: string }[]): boolean {
  return Boolean(place) && rows.some(r => r.raw === place);
}
