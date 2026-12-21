/** Copy for the Spanish and Hebrew page. Rendered inside <main lang dir>. */
export type Copy = {
  title: string; intro: string;
  inApp: string; steps: string[]; clearNote: string;
  what: string; deleted: string[]; kept: string;
  deleteTitle: string; signIn: string; signInRest: string; noAccount: string; emailButton: string; orWrite: string;
  seeAlso: string; privacy: string;
};

export const ES: Copy = {
  title: "Eliminar su cuenta y sus datos",
  intro: "Puede eliminar lo que guardamos sobre usted en cualquier momento. No se elimina nada hasta que usted lo confirma.",
  inApp: "En la app",
  steps: [
    "Abra la app White Glove Itineraries y vaya a Ajustes → Eliminar mis datos.",
    "Elija qué eliminar y revise la lista. Todavía no se elimina nada.",
    "Escriba DELETE para confirmar. Esto elimina lo que guardamos en nuestros servidores sobre usted, como se indica abajo.",
  ],
  clearNote: "Ajustes → Privacidad → Borrar mis datos es distinto: solo elimina los viajes, los archivos de la Wallet y los ajustes guardados en ese teléfono.",
  what: "Qué se elimina",
  deleted: [
    "Su cuenta de inicio de sesión y todo lo guardado en ella: los viajes que creó, los lugares guardados y las preferencias.",
    "Los mensajes que envió en conversaciones del viaje, y las fotos y notas de voz en ellos.",
    "Sus ajustes de notificaciones y los tokens de notificaciones push de sus teléfonos.",
    "Sus accesos a los viajes. Los códigos personales y los accesos de la app dejan de funcionar.",
    "Los mensajes que envió a soporte con la sesión iniciada, y cualquier foto adjunta.",
    "Las marcas de su lista de equipaje en sus viajes.",
    "Los archivos de la Wallet guardados en su cuenta, o para su acceso al viaje.",
  ],
  kept: "Los mensajes que escribieron otras personas no se eliminan. El itinerario de un viaje pertenece a quien lo planificó; pídale que lo quite de él.",
  deleteTitle: "Eliminar su cuenta",
  signIn: "Inicie sesión",
  signInRest: " para eliminar su cuenta en esta página. Primero verá qué se eliminará y lo confirmará.",
  noAccount: "¿No tiene cuenta o no puede iniciar sesión? Escríbanos desde la dirección que usa con White Glove Itineraries. Confirmaremos que es usted antes de eliminar nada.",
  emailButton: "Enviar una solicitud de eliminación",
  orWrite: "O escriba a",
  seeAlso: "Vea también nuestra",
  privacy: "política de privacidad",
};

export const HE: Copy = {
  title: "מחיקת החשבון והנתונים שלכם",
  intro: "אתם יכולים למחוק את מה שאנחנו שומרים עליכם בכל עת. שום דבר לא נמחק עד שאתם מאשרים.",
  inApp: "באפליקציה",
  steps: [
    "פתחו את אפליקציית White Glove Itineraries ועברו אל הגדרות ← מחיקת הנתונים שלי.",
    "בחרו מה למחוק ועברו על הרשימה. עדיין שום דבר לא נמחק.",
    "הקלידו DELETE כדי לאשר. הפעולה מוחקת את מה שאנחנו שומרים עליכם בשרתים שלנו, כמפורט בהמשך.",
  ],
  clearNote: "הגדרות ← פרטיות ← ניקוי הנתונים שלי הוא דבר אחר: הוא מוחק רק את הטיולים, קובצי הארנק וההגדרות שנשמרו באותו טלפון.",
  what: "מה נמחק",
  deleted: [
    "חשבון ההתחברות שלכם וכל מה ששמור בו: הטיולים שיצרתם, מקומות שמורים והעדפות.",
    "הודעות ששלחתם בשיחות של הטיול, והתמונות וההודעות הקוליות שבהן.",
    "הגדרות ההתראות שלכם ואסימוני ה־push של הטלפונים שלכם.",
    "הכניסות שלכם לטיולים. קודים אישיים וכניסות מהאפליקציה מפסיקים לעבוד.",
    "הודעות ששלחתם לתמיכה כשהייתם מחוברים, וכל תמונה שצורפה אליהן.",
    "הסימונים שלכם ברשימת האריזה בטיולים שלכם.",
    "קובצי הארנק שנשמרו בחשבון שלכם, או עבור הכניסה שלכם לטיול.",
  ],
  kept: "הודעות שאנשים אחרים כתבו לא נמחקות. המסלול של טיול שייך למי שתכנן אותו; בקשו ממנו להסיר אתכם ממנו.",
  deleteTitle: "מחיקת החשבון שלכם",
  signIn: "התחברו",
  signInRest: " כדי למחוק את החשבון שלכם בדף זה. קודם תראו מה יימחק ותאשרו.",
  noAccount: "אין לכם חשבון, או שאינכם יכולים להתחבר? כתבו לנו מהכתובת שבה אתם משתמשים ב־White Glove Itineraries. נוודא שזה אתם לפני שנמחק משהו.",
  emailButton: "שליחת בקשת מחיקה באימייל",
  orWrite: "או כתבו אל",
  seeAlso: "ראו גם את",
  privacy: "מדיניות הפרטיות",
};
