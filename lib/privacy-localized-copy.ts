/** Copy for the Spanish and Hebrew page. Rendered inside <main lang dir>. */
export type Item = { label?: string; text: string };
export type Block = { title: string; contact?: boolean; paras?: string[]; items?: Item[]; subs?: { title: string; paras: string[] }[] };

export type Copy = {
  kicker: string;
  title: string;
  updated: string;
  intro: string;
  blocks: Block[];
  appTitle: string;
  appUpdated: string;
  appBlocks: Block[];
  deleteTitle: string;
  deleteText: string;
  deleteLink: string;
  deleteMail: string;
};

export const ES: Copy = {
  kicker: "White Glove Itineraries",
  title: "Política de privacidad",
  updated: "Última actualización: 20 de diciembre de 2026",
  intro: "White Glove Itineraries («nosotros»), operado por White Glove Travel, LLC, ofrece herramientas para planificar y organizar viajes en whitegloveitineraries.com. Esta política explica qué información recopilamos, cómo la usamos y qué opciones tiene usted.",
  blocks: [
    { title: "Información que recopilamos", paras: ["Recopilamos solo lo que necesitamos para ofrecer el servicio:"], items: [
      { label: "Datos de la cuenta", text: "su correo electrónico y una contraseña. Las contraseñas se guardan solo en forma cifrada (hash); nunca guardamos ni vemos su contraseña." },
      { label: "Contenido que guarda", text: "los destinos, rutas y favoritos que agrega a su cuenta." },
      { label: "Contenido de viajes familiares", text: "datos de los viajeros, mensajes del grupo, archivos de reservas y tarjetas de embarque que agrega. Los miembros del viaje pueden leer el chat del grupo. Los archivos de la Wallet asignados a un viajero están disponibles para ese viajero y el organizador. Los reportes incluyen el mensaje seleccionado para su revisión." },
      { label: "Búsquedas y datos del viaje", text: "las ciudades, vuelos y hoteles que busca, para mostrarle resultados y herramientas relevantes." },
      { label: "Estadísticas de uso", text: "conteos agregados como visitas a páginas, términos de búsqueda populares, copias de plantillas, sesiones del navegador y categorías de origen del tráfico. Una marca en el almacenamiento del navegador ayuda a contar las sesiones que regresan sin registrar un identificador. Estos totales no están vinculados a su identidad." },
      { label: "Cookies", text: "una cookie de inicio de sesión que lo mantiene conectado y, cuando está activada, una cookie de acceso al sitio. No usamos cookies publicitarias." },
    ] },
    { title: "Cómo usamos su información", items: [
      { text: "Para iniciar su sesión, mantener su cuenta segura y tener sus viajes disponibles en sus dispositivos." },
      { text: "Para enviar correos de la cuenta y del viaje, como códigos de inicio de sesión y de restablecimiento de contraseña, y recordatorios de un viaje próximo." },
      { text: "Para operar la app del viaje y sus conversaciones de grupo para las personas con quienes comparte un viaje." },
      { text: "Para entender qué partes del sitio se usan y así mejorarlo." },
    ], paras: ["No vendemos su información personal ni la usamos para publicidad."] },
    { title: "Socios de reservas", paras: ["Cuando busca vuelos, hoteles, autos de alquiler, actividades, traslados, eSIM o seguros, se le envía a un socio de viajes independiente, que recibe su búsqueda, como lugares y fechas, y gestiona cualquier reserva según su propia política de privacidad. Los enlaces y widgets de socios en nuestras páginas pueden usar las cookies propias del socio para que una reserva se nos atribuya. No recibimos sus datos de pago de los socios."] },
    { title: "Proveedores con quienes compartimos información", paras: ["Usamos un número pequeño de proveedores para operar el servicio y compartimos solo lo que cada uno necesita para su trabajo:"], items: [
      { label: "Alojamiento, almacenamiento y bases de datos", text: "las empresas que alojan el sitio y guardan cuentas, viajes, adjuntos y mensajes en nuestro nombre." },
      { label: "Correo electrónico", text: "para enviar correos de la cuenta y del viaje, y para recibir confirmaciones que usted reenvía a su viaje." },
      { label: "Mapas y búsqueda de direcciones", text: "cuando busca una dirección, lo que escribe se envía desde su navegador al proveedor de mapas para sugerir coincidencias." },
      { label: "Soporte del itinerario", text: "si decide compartir un viaje guardado con soporte, una copia de solo lectura de su programa está disponible con un código de un solo uso durante un máximo de una hora. El acceso queda registrado. La copia no incluye notas, referencias de reserva, documentos ni chat." },
      { label: "Estado de vuelos", text: "para los vuelos que sigue en un viaje guardado, el número y la fecha del vuelo se envían a un proveedor de datos de vuelos para revisar cambios." },
    ] },
    { title: "Su cuenta de White Glove", paras: ["Su cuenta y la información guardada que corresponda se comparten entre los productos participantes de White Glove. La información privada de su viaje sigue sujeta a los permisos que usted otorga."] },
    { title: "Extensión y marcador Guardar en el viaje", paras: ["La extensión del navegador de White Glove Itineraries y el marcador Guardar en el viaje envían la URL de la página, el título de la página y el texto que usted haya seleccionado, y solo cuando usted hace clic. Guardan esa información en el viaje que usted elige. No se lee nada en segundo plano. No vendemos ni compartimos esta información."] },
    { title: "Cuánto tiempo la conservamos", paras: ["Conservamos su cuenta y sus viajes mientras su cuenta esté abierta. Los códigos de inicio de sesión y de restablecimiento vencen automáticamente. La conversación de grupo de cada viaje conserva sus mensajes más recientes, como se describe más abajo. Puede pedirnos que eliminemos su cuenta y sus datos en cualquier momento."] },
    { title: "Preferencias de viaje y el asistente de IA", paras: [
      "Si tiene una cuenta, puede guardar preferencias de viaje: el ritmo que le gusta, sus intereses, requisitos de kashrut y Shabat, dónde prefiere alojarse, cómo prefiere moverse y cualquier necesidad de acceso. Usted las elige en la página de su cuenta; no se agrega nada a partir de lo que busca, abre o pregunta.",
      "Cuando usa el asistente de IA con la sesión iniciada, esas preferencias guardadas se envían con su pregunta para que la respuesta se adapte a su forma de viajar. No se envía nada más sobre usted: ni su nombre, ni su correo, ni sus viajes, ni nada que haya preguntado antes. La página de su cuenta muestra el texto exacto que recibe el asistente.",
      "Sus preferencias también completan las preguntas de planificación para que no se le hagan dos veces. Cambiar una respuesta mientras planifica un viaje se aplica a ese viaje y no cambia lo guardado.",
      "Puede cambiar cualquier preferencia, o eliminarlas todas, desde la página de su cuenta en cualquier momento. Al eliminarlas, se borran de nuestros registros; eso no afecta las respuestas que ya recibió. Por separado, si tiene la sesión iniciada, guardamos una lista corta de los últimos lugares sobre los que estuvo leyendo, para que pueda continuar en otro dispositivo. Esa lista tiene como máximo ocho lugares, se borra sola después de dos semanas, nunca se usa para otra cosa y tiene su propio botón para olvidarla.",
    ] },
    { title: "Seguridad", paras: ["Protegemos su información con medidas estándar de la industria: las contraseñas se guardan con sal y hash, las sesiones y los códigos de la cuenta están firmados criptográficamente y tienen límite de tiempo, y el tráfico se sirve mediante conexiones cifradas. Ningún servicio en línea puede ser perfectamente seguro, pero trabajamos para mantener su información segura."] },
    { title: "Sus opciones", paras: ["Puede revisar y cambiar sus viajes y preferencias desde su cuenta en cualquier momento. Para acceder, corregir, exportar o eliminar su información personal, escríbanos y le ayudaremos. Si prefiere no recibir recordatorios de viaje, díganoslo y los detendremos; los correos de la cuenta y de seguridad son necesarios para usar una cuenta."] },
    { title: "Menores", paras: ["White Glove Itineraries está pensado para adultos que planifican viajes y no está dirigido a menores. No recopilamos a sabiendas información de menores. Los nombres de viajeros que agrega a un viaje el adulto que lo planifica se conservan solo como parte de ese viaje."] },
    { title: "Cambios en esta política", paras: ["Podemos actualizar esta política de vez en cuando. Cuando lo hagamos, cambiaremos la fecha de «Última actualización» de arriba. Los cambios importantes se indicarán en esta página."] },
    { title: "Contacto", contact: true, paras: ["¿Tiene preguntas sobre esta política o su información? Escriba a"] },
  ],
  appTitle: "Privacidad de la app de viajes",
  appUpdated: "Actualizado el 20 de diciembre de 2026",
  appBlocks: [
    { title: "Su Wallet de viaje", paras: [
      "Las tarjetas de embarque, confirmaciones de hotel, entradas y otros documentos de viaje que agrega a la Wallet se guardan en ese dispositivo. Cuando tiene la sesión iniciada en el viaje, la app también sube una copia a su cuenta, para que los mismos archivos estén en sus otros dispositivos. Si entró con un código personal del viaje y no tiene cuenta, la copia se guarda para ese acceso al viaje. Las copias se guardan en nuestro almacenamiento privado de archivos. Son privadas: nadie más en el viaje puede abrirlas, y el código del viaje por sí solo no las abre. Las conservamos hasta que usted elimine el archivo o elimine sus datos. Los adjuntos del itinerario compartido son aparte y mantienen sus propios permisos de acceso.",
      "Puede eliminar un archivo de la Wallet en cualquier momento, en el teléfono o desde su cuenta. Al cerrar sesión se borran los archivos de la Wallet guardados en ese dispositivo. Borrar los datos de la app o desinstalarla también puede eliminar esos archivos.",
    ] },
    { title: "Llamadas de voz", paras: ["Las llamadas de voz entre las personas de un viaje usan LiveKit, un proveedor de llamadas. Cuando inicia o se une a una llamada, nuestro servidor le da a su app un pase de corta duración para esa llamada. El pase incluye su identificador de miembro en el viaje y el nombre visible que se muestra para usted. Durante la llamada, el audio pasa por LiveKit. No grabamos las llamadas. Nuestro servidor guarda el estado de la llamada actual, como quién la inició, quién se unió o la rechazó y cuándo, solo mientras la llamada está abierta y durante un tiempo corto después de que termina. Cuando una llamada termina, se agrega una línea sobre ella, con el nombre visible de quien llamó, al chat General del viaje. Esa línea sigue las mismas reglas que los demás mensajes del chat."] },
    { title: "Funciones de IA", paras: [
      "Agregar rápido, en la app, puede usar Gemini de Google para leer una nota corta. La nota que escribió o dictó, de hasta 300 caracteres, se envía junto con las fechas del viaje, su zona horaria y su idioma a nuestro servidor, que los envía a Gemini. Nuestro servidor no guarda la nota. Solo cuenta las solicitudes para limitar cuántas veces se usa la función. Agregar rápido también envía si usted confirmó que tiene 18 años o más, y el país configurado en su teléfono y en su SIM, para saber si la función de IA está disponible para usted. Tampoco guardamos esos datos. Agregar rápido usa el nivel gratuito de Gemini, y Google puede usar lo que se envía para mejorar sus productos. No escriba números de pasaporte, de tarjeta ni otros números privados en Agregar rápido.",
      "En el sitio web, el asistente de IA, la importación inteligente, las sugerencias de equipaje, las sugerencias de itinerario y la traducción envían el texto o archivo que usted les da a un proveedor de IA, que puede ser Gemini de Google.",
    ] },
    { title: "Mapas y búsqueda de lugares", paras: [
      "El mapa del viaje en la app se dibuja con mosaicos de mapa de OpenFreeMap, basados en datos de OpenStreetMap. Su teléfono pide los mosaicos de la zona que se muestra en el mapa, así que OpenFreeMap recibe esas solicitudes y su dirección IP. La ubicación de su teléfono no se envía con ellas.",
      "Cuando busca un lugar en Agregar rápido, el texto del lugar que escribió y su idioma llegan a nuestro servidor, que los reenvía a la búsqueda de lugares de OpenStreetMap (Nominatim). Si el viaje tiene un destino, también se envían las coordenadas del destino, para mostrar primero los lugares cercanos. La ubicación de su teléfono no se envía. Nuestro servidor puede guardar la búsqueda y sus resultados en una caché hasta 7 días, para no repetir la misma búsqueda.",
    ] },
    { title: "Códigos del viaje y conversaciones de grupo", paras: [
      "Un enlace público o un código del viaje abre solo el itinerario compartido. No abre el chat familiar. Para entrar a la conversación familiar hace falta una invitación individual y la cuenta iniciada que le corresponde, o el código personal que le dio el organizador. Mantenga el código en privado: cualquiera que lo tenga puede abrir el itinerario compartido. Los nombres visibles del chat los eligen los viajeros y no son identidades verificadas.",
      "Los mensajes del grupo y los nombres visibles se guardan en nuestros servidores para que las personas del viaje puedan leerlos. Una cookie de participante firmada recuerda su identidad del chat en ese dispositivo. Cada canal del viaje conserva sus últimos 500 mensajes; las conversaciones no vencen automáticamente cuando terminan las fechas del viaje. Revocar un código de viaje cierra el acceso mediante ese código.",
      "Para pedir acceso a su información o su eliminación, use los datos de contacto de esta política de privacidad. Eliminar un archivo de la Wallet es distinto de eliminar un adjunto del itinerario compartido o un mensaje del grupo.",
      "Contactar con soporte. Cuando nos escribe desde la app o el sitio web, guardamos su mensaje, cualquier foto que adjunte y, si deja activado el diagnóstico, la versión de su app y el modelo de su teléfono, solo para responderle. Los eliminamos después de 180 días, o antes si usted elimina sus datos.",
    ] },
    { title: "Permisos de la app", paras: ["La app White Glove Itineraries pide un permiso del dispositivo solo cuando usa una función que lo necesita. Puede decir que no, o desactivar un permiso después en los ajustes de su teléfono o navegador. El resto de la app sigue funcionando. Lo que pide la app depende de la versión."], subs: [
      { title: "App Android 2.0.3", paras: [
        "Ubicación (opcional). Si la activa, la app lee la ubicación precisa o aproximada de su teléfono solo mientras está abierta, para mostrarle en el mapa del viaje, dar indicaciones desde donde está y mostrar en qué ciudad se encuentra. Su ubicación se queda en su teléfono: nunca se envía a White Glove Travel ni a nadie más, nunca se guarda en nuestros servidores y nunca se rastrea, comparte ni vende. La ciudad de Hoy se encuentra en su teléfono comparando su posición con los lugares de su viaje. El clima usa su itinerario, no su ubicación. Puede elegir precisa o aproximada, y todo funciona de las dos formas. Está desactivada a menos que la active, y puede desactivarla en cualquier momento en Ajustes → Privacidad. El mapa del viaje se dibuja con MapLibre usando mosaicos de OpenFreeMap, basados en datos de OpenStreetMap (© colaboradores de OpenStreetMap). Las indicaciones y el enlace Mapa del hotel abren Google Maps solo con el destino, nunca con su posición.",
        "Cámara y micrófono. Puede enviar fotos y notas de voz en una conversación del viaje. La app pide la cámara solo cuando toca para tomar una foto, y el micrófono solo cuando toca para grabar una nota de voz. Graba solo mientras usted graba. Para enviar una foto que ya está en su teléfono, la app usa el selector de fotos de Android: usted elige las fotos que quiere, y la app nunca obtiene acceso al resto de su galería. Las fotos y notas de voz que envía se guardan en nuestros servidores con los mensajes del viaje, para que las personas de esa conversación puedan verlas y escucharlas, con las mismas reglas que los demás mensajes.",
        "Notificaciones (opcional). Si activa las notificaciones, guardamos el token de notificaciones push de su teléfono (un identificador del dispositivo de Google Firebase Cloud Messaging) junto con sus opciones de notificación, idioma, zona horaria, versión de la app y el viaje en el que inició sesión, solo para entregar nuevos mensajes del chat, novedades del viaje y llamadas entrantes. Lo eliminamos cuando desactiva las notificaciones, cierra sesión o elimina sus datos. Google entrega las notificaciones, así que Google recibe el token y lo que muestra la notificación, que puede incluir el nombre de quien escribe y una vista previa corta de un mensaje del chat.",
      ] },
      { title: "Versiones anteriores de Android y la app de viajes en el navegador", paras: [
        "Micrófono. La app pide el micrófono solo cuando toca para grabar una nota de voz en una conversación del viaje, y graba solo mientras usted graba. Una nota de voz que envía se guarda en nuestros servidores con los mensajes del viaje para que las personas de esa conversación puedan escucharla, y sigue las mismas reglas que los demás mensajes.",
        "Ubicación. La app puede pedir su ubicación cuando decide compartir un lugar en una conversación del viaje. La posición de su dispositivo centra el mapa para que pueda elegir el punto. La app no rastrea su ubicación en segundo plano. Solo el lugar que decide enviar se comparte con el viaje y se guarda con sus mensajes. El mapa y la búsqueda de direcciones de esa pantalla los proporciona Google Maps, así que Google recibe esas solicitudes de mapa y búsqueda según su propia política de privacidad.",
        "Cámara. Las versiones anteriores de Android no piden el permiso de cámara. Aun así, puede adjuntar fotos o videos que ya están en su dispositivo a una conversación del viaje.",
      ] },
    ] },
  ],
  deleteTitle: "Eliminar su cuenta de White Glove Itineraries",
  deleteText: "Escríbanos desde la dirección con la que inicia sesión. Verificaremos su solicitud y le responderemos sobre la eliminación de su cuenta y los datos asociados. También puede eliminar su cuenta usted mismo, y ver exactamente qué se elimina, en",
  deleteLink: "Eliminar su cuenta y sus datos",
  deleteMail: "Solicitar la eliminación de la cuenta",
};

export const HE: Copy = {
  kicker: "White Glove Itineraries",
  title: "מדיניות פרטיות",
  updated: "עדכון אחרון: 20 בדצמבר 2026",
  intro: "White Glove Itineraries (״אנחנו״), המופעל על ידי White Glove Travel, LLC, מספק כלים לתכנון ולארגון נסיעות באתר whitegloveitineraries.com. מדיניות זו מסבירה איזה מידע אנחנו אוספים, איך אנחנו משתמשים בו ואילו אפשרויות עומדות לרשותכם.",
  blocks: [
    { title: "המידע שאנחנו אוספים", paras: ["אנחנו אוספים רק את מה שדרוש להפעלת השירות:"], items: [
      { label: "פרטי חשבון", text: "כתובת האימייל והסיסמה שלכם. הסיסמאות נשמרות רק בצורה מוצפנת (hash); אנחנו אף פעם לא שומרים ולא רואים את הסיסמה שלכם." },
      { label: "תוכן שאתם שומרים", text: "היעדים, המסלולים והמועדפים שאתם מוסיפים לחשבון." },
      { label: "תוכן של טיול משפחתי", text: "פרטי נוסעים, הודעות קבוצה, קובצי הזמנה וכרטיסי עלייה למטוס שאתם מוסיפים. חברי הטיול יכולים לקרוא את הצ׳אט הקבוצתי. קובצי ארנק שמשויכים לנוסע זמינים לאותו נוסע ולמארגן. דיווחים כוללים את ההודעה שנבחרה, לצורך בדיקה." },
      { label: "חיפושים ופרטי טיול", text: "הערים, הטיסות והמלונות שאתם מחפשים, כדי שנוכל להציג תוצאות וכלים רלוונטיים." },
      { label: "נתוני שימוש", text: "ספירות מצטברות כמו צפיות בדפים, מונחי חיפוש נפוצים, העתקות של תבניות, הפעלות דפדפן וקטגוריות של מקור התנועה. סימון באחסון הדפדפן עוזר לספור הפעלות חוזרות בלי לרשום מזהה. הסכומים האלה לא מקושרים לזהות שלכם." },
      { label: "עוגיות (Cookies)", text: "עוגיית התחברות שמשאירה אתכם מחוברים, וכאשר היא מופעלת, עוגיית גישה לאתר. אנחנו לא משתמשים בעוגיות פרסום." },
    ] },
    { title: "איך אנחנו משתמשים במידע", items: [
      { text: "כדי לחבר אתכם, לשמור על החשבון שלכם ולאפשר גישה לטיולים שלכם מהמכשירים שלכם." },
      { text: "כדי לשלוח אימיילים של החשבון והטיול, כמו קודי התחברות ואיפוס סיסמה ותזכורות על טיול קרוב." },
      { text: "כדי להפעיל את אפליקציית הטיול ואת שיחות הקבוצה שלה עבור האנשים שאיתם אתם משתפים טיול." },
      { text: "כדי להבין באילו חלקים של האתר משתמשים, ולשפר אותו." },
    ], paras: ["אנחנו לא מוכרים את המידע האישי שלכם ולא משתמשים בו לפרסום."] },
    { title: "שותפי הזמנות", paras: ["כשאתם מחפשים טיסות, מלונות, השכרת רכב, פעילויות, הסעות, eSIM או ביטוח, אתם מועברים לשותף נסיעות עצמאי, שמקבל את החיפוש שלכם, כמו מקומות ותאריכים, ומטפל בכל הזמנה לפי מדיניות הפרטיות שלו. קישורים ורכיבי הזמנה של שותפים בדפים שלנו עשויים להשתמש בעוגיות של השותף, כדי שהזמנה תיזקף לזכותנו. אנחנו לא מקבלים מהשותפים את פרטי התשלום שלכם."] },
    { title: "ספקים שאיתם אנחנו משתפים מידע", paras: ["אנחנו משתמשים במספר קטן של ספקים להפעלת השירות, ומשתפים רק את מה שכל אחד מהם צריך כדי לבצע את עבודתו:"], items: [
      { label: "אחסון, אחסון קבצים ומסדי נתונים", text: "החברות שמארחות את האתר ושומרות חשבונות, טיולים, קבצים מצורפים והודעות בשמנו." },
      { label: "אימייל", text: "כדי לשלוח אימיילים של החשבון והטיול, ולקבל אישורים שאתם מעבירים לטיול שלכם." },
      { label: "מפות וחיפוש כתובות", text: "כשאתם מחפשים כתובת, מה שאתם מקלידים נשלח מהדפדפן שלכם לספק המפות כדי להציע התאמות." },
      { label: "תמיכה במסלול", text: "אם תבחרו לשתף טיול שמור עם התמיכה, עותק לקריאה בלבד של לוח הזמנים שלו זמין עם קוד חד־פעמי לעד שעה. הגישה נרשמת. העותק לא כולל הערות, מספרי הזמנה, מסמכים או צ׳אט." },
      { label: "סטטוס טיסה", text: "עבור טיסות שאתם עוקבים אחריהן בטיול שמור, מספר הטיסה והתאריך נשלחים לספק נתוני טיסות כדי לבדוק שינויים." },
    ] },
    { title: "החשבון שלכם ב־White Glove", paras: ["החשבון שלכם והמידע השמור המתאים משותפים בין מוצרי White Glove המשתתפים. המידע הפרטי של הטיול שלכם נשאר כפוף להרשאות שאתם נותנים."] },
    { title: "תוסף וסימנייה לשמירה לטיול", paras: ["תוסף הדפדפן של White Glove Itineraries והסימנייה לשמירה לטיול שולחים את כתובת הדף, את כותרת הדף ואת הטקסט שבחרתם, ורק כשאתם לוחצים. הם שומרים את המידע הזה בטיול שאתם בוחרים. שום דבר לא נקרא ברקע. אנחנו לא מוכרים ולא משתפים את המידע הזה."] },
    { title: "כמה זמן אנחנו שומרים אותו", paras: ["אנחנו שומרים את החשבון והטיולים שלכם כל עוד החשבון פתוח. קודי התחברות ואיפוס פגים אוטומטית. שיחת הקבוצה של כל טיול שומרת את ההודעות האחרונות שלה, כמתואר בהמשך. אתם יכולים לבקש מאיתנו למחוק את החשבון והנתונים שלכם בכל עת."] },
    { title: "העדפות נסיעה ועוזר ה־AI", paras: [
      "אם יש לכם חשבון, אתם יכולים לשמור העדפות נסיעה: הקצב שאתם אוהבים, תחומי העניין שלכם, דרישות כשרות ושבת, איפה אתם מעדיפים ללון, איך אתם מעדיפים להתנייד וכל צורך בנגישות. אתם בוחרים אותן בדף החשבון; שום דבר לא נוסף אליהן ממה שאתם מחפשים, פותחים או שואלים.",
      "כשאתם משתמשים בעוזר ה־AI כשאתם מחוברים, ההעדפות השמורות נשלחות יחד עם השאלה שלכם כדי שהתשובה תתאים לדרך שבה אתם מטיילים. שום דבר אחר עליכם לא נשלח איתה: לא השם, לא האימייל, לא הטיולים ולא שום דבר ששאלתם קודם. דף החשבון מציג את הנוסח המדויק שהעוזר מקבל.",
      "ההעדפות שלכם גם ממלאות את שאלות התכנון, כדי שלא תישאלו אותן פעמיים. שינוי תשובה בזמן תכנון טיול חל על אותו טיול ולא משנה את מה ששמור.",
      "אתם יכולים לשנות כל העדפה, או למחוק את כולן, מדף החשבון בכל עת. המחיקה מסירה אותן מהרישומים שלנו; היא לא משפיעה על תשובות שכבר קיבלתם. בנפרד, אם אתם מחוברים, אנחנו שומרים רשימה קצרה של המקומות האחרונים שעליהם קראתם, כדי שתוכלו להמשיך מאותה נקודה במכשיר אחר. הרשימה כוללת עד שמונה מקומות, נמחקת מעצמה אחרי שבועיים, אף פעם לא משמשת לשום מטרה אחרת, ויש לה כפתור משלה לשכוח אותה.",
    ] },
    { title: "אבטחה", paras: ["אנחנו מגנים על המידע שלכם באמצעים מקובלים בתעשייה: סיסמאות נשמרות עם salt ו־hash, הפעלות התחברות וקודי חשבון חתומים קריפטוגרפית ומוגבלים בזמן, והתעבורה עוברת בחיבורים מוצפנים. שום שירות מקוון לא יכול להיות מאובטח לחלוטין, אבל אנחנו פועלים כדי לשמור על המידע שלכם."] },
    { title: "האפשרויות שלכם", paras: ["אתם יכולים לעיין בטיולים ובהעדפות שלכם ולשנות אותם מהחשבון בכל עת. כדי לגשת למידע האישי שלכם, לתקן, לייצא או למחוק אותו, כתבו לנו ונעזור. אם אתם מעדיפים לא לקבל תזכורות טיול, ספרו לנו ונפסיק אותן; אימיילים של החשבון ושל אבטחה נחוצים לשימוש בחשבון."] },
    { title: "ילדים", paras: ["White Glove Itineraries מיועד למבוגרים שמתכננים נסיעות ואינו מיועד לילדים. אנחנו לא אוספים ביודעין מידע מילדים. שמות של נוסעים שהמבוגר שמתכנן את הטיול מוסיף נשמרים רק כחלק מאותו טיול."] },
    { title: "שינויים במדיניות זו", paras: ["אנחנו עשויים לעדכן מדיניות זו מדי פעם. כשנעשה זאת, נעדכן את תאריך ״עדכון אחרון״ שלמעלה. שינויים משמעותיים יצוינו בדף זה."] },
    { title: "יצירת קשר", contact: true, paras: ["יש לכם שאלות על מדיניות זו או על המידע שלכם? כתבו אל"] },
  ],
  appTitle: "פרטיות באפליקציית הנסיעות",
  appUpdated: "עודכן ב־20 בדצמבר 2026",
  appBlocks: [
    { title: "ארנק הנסיעות שלכם", paras: [
      "כרטיסי עלייה למטוס, אישורי מלון, כרטיסים ומסמכי נסיעה אחרים שאתם מוסיפים לארנק נשמרים באותו מכשיר. כשאתם מחוברים לטיול, האפליקציה גם מעלה עותק לחשבון שלכם, כך שאותם קבצים נמצאים במכשירים האחרים שלכם. אם נכנסתם עם קוד טיול אישי ואין לכם חשבון, העותק נשמר עבור אותה כניסה לטיול. העותקים נשמרים באחסון הקבצים הפרטי שלנו. הם פרטיים לכם: אף אחד אחר בטיול לא יכול לפתוח אותם, וקוד הטיול לבדו לא פותח אותם. אנחנו שומרים אותם עד שאתם מוחקים את הקובץ, או עד שאתם מוחקים את הנתונים שלכם. קבצים מצורפים של המסלול המשותף הם נפרדים ושומרים על הרשאות הגישה שלהם.",
      "אתם יכולים למחוק קובץ מהארנק בכל עת, בטלפון או מהחשבון. התנתקות מוחקת את קובצי הארנק שנשמרו באותו מכשיר. גם ניקוי נתוני האפליקציה או הסרתה עשויים למחוק את הקבצים האלה.",
    ] },
    { title: "שיחות קוליות", paras: ["שיחות קוליות בין האנשים בטיול משתמשות ב־LiveKit, ספק שירותי שיחות. כשאתם מתחילים שיחה או מצטרפים אליה, השרת שלנו נותן לאפליקציה אישור קצר־טווח לאותה שיחה. האישור כולל את מזהה החבר שלכם בטיול ואת שם התצוגה שמופיע עבורכם. במהלך השיחה, השמע עובר דרך LiveKit. אנחנו לא מקליטים שיחות. השרת שלנו שומר את מצב השיחה הנוכחית, כמו מי התחיל אותה, מי הצטרף או דחה ומתי, רק בזמן שהשיחה פתוחה ולזמן קצר אחרי שהיא מסתיימת. כששיחה מסתיימת, שורה אחת עליה, עם שם התצוגה של המתקשר, נוספת לצ׳אט הכללי של הטיול. השורה נשמרת לפי אותם כללים כמו שאר הודעות הצ׳אט."] },
    { title: "יכולות AI", paras: [
      "הוספה מהירה באפליקציה יכולה להשתמש ב־Gemini של Google כדי לקרוא פתק קצר. הפתק שהקלדתם או אמרתם, עד 300 תווים, נשלח יחד עם תאריכי הטיול, אזור הזמן שלו והשפה שלכם לשרת שלנו, ששולח אותם ל־Gemini. השרת שלנו לא שומר את הפתק. הוא רק סופר בקשות, כדי להגביל כמה פעמים משתמשים ביכולת. הוספה מהירה שולחת גם אם אישרתם שאתם בני 18 ומעלה, ואת המדינה שמוגדרת בטלפון ובכרטיס ה־SIM שלכם, כדי לדעת אם יכולת ה־AI זמינה לכם. גם את אלה אנחנו לא שומרים. הוספה מהירה משתמשת ברמה החינמית של Gemini, ו־Google עשויה להשתמש במה שנשלח כדי לשפר את המוצרים שלה. אל תקלידו בהוספה מהירה מספרי דרכון, מספרי כרטיס או מספרים פרטיים אחרים.",
      "באתר, עוזר ה־AI, הייבוא החכם, הצעות לאריזה, הצעות למסלול והתרגום שולחים את הטקסט או הקובץ שאתם נותנים להם לספק AI, שיכול להיות Gemini של Google.",
    ] },
    { title: "מפות וחיפוש מקומות", paras: [
      "מפת הטיול באפליקציה משורטטת מאריחי מפה של OpenFreeMap, שמבוססים על נתוני OpenStreetMap. הטלפון שלכם מבקש את האריחים של האזור שמוצג במפה, ולכן OpenFreeMap מקבל את הבקשות האלה ואת כתובת ה־IP שלכם. המיקום של הטלפון לא נשלח איתן.",
      "כשאתם מחפשים מקום בהוספה מהירה, טקסט המקום שהקלדתם והשפה שלכם מגיעים לשרת שלנו, שמעביר אותם לחיפוש המקומות של OpenStreetMap (Nominatim). אם לטיול יש יעד, נשלחות גם נקודות הציון של היעד, כדי להציג קודם מקומות קרובים. המיקום של הטלפון לא נשלח. השרת שלנו עשוי לשמור את החיפוש ואת התוצאות שלו במטמון לעד 7 ימים, כדי לא לחזור על אותו חיפוש.",
    ] },
    { title: "קודי טיול ושיחות קבוצה", paras: [
      "קישור ציבורי או קוד טיול פותח רק את המסלול המשותף. הוא לא פותח את הצ׳אט המשפחתי. גישה לשיחה המשפחתית דורשת הזמנה אישית ואת החשבון המחובר שמתאים לה, או את הקוד האישי שנתן מארגן הטיול. שמרו על הקוד בפרטיות: כל מי שיש לו אותו יכול לפתוח את המסלול המשותף. שמות התצוגה בצ׳אט נבחרים על ידי הנוסעים ואינם זהויות מאומתות.",
      "הודעות הקבוצה ושמות התצוגה נשמרים בשרתים שלנו כדי שהאנשים בטיול יוכלו לקרוא אותם. עוגיית משתתף חתומה זוכרת את זהות הצ׳אט שלכם באותו מכשיר. כל ערוץ בטיול שומר את 500 ההודעות האחרונות שלו; השיחות לא פגות אוטומטית כשתאריכי הטיול מסתיימים. ביטול קוד טיול סוגר את הגישה דרך אותו קוד.",
      "כדי לבקש גישה למידע שלכם או את מחיקתו, השתמשו בפרטי הקשר שבמדיניות פרטיות זו. מחיקת קובץ מהארנק נפרדת ממחיקה של קובץ מצורף במסלול המשותף או של הודעת קבוצה.",
      "פנייה לתמיכה. כשאתם כותבים לנו מהאפליקציה או מהאתר, אנחנו שומרים את ההודעה שלכם, כל תמונה שצירפתם, ואם השארתם את נתוני האבחון מופעלים, את גרסת האפליקציה ודגם הטלפון, רק כדי לענות לכם. אנחנו מוחקים אותם אחרי 180 יום, או מוקדם יותר אם אתם מוחקים את הנתונים שלכם.",
    ] },
    { title: "הרשאות האפליקציה", paras: ["אפליקציית White Glove Itineraries מבקשת הרשאת מכשיר רק כשאתם משתמשים ביכולת שזקוקה לה. אתם יכולים לסרב, או לכבות הרשאה מאוחר יותר בהגדרות הטלפון או הדפדפן. שאר האפליקציה ממשיכה לעבוד. מה שהאפליקציה מבקשת תלוי בגרסה."], subs: [
      { title: "אפליקציית אנדרואיד 2.0.3", paras: [
        "מיקום (רשות). אם תפעילו אותו, האפליקציה קוראת את המיקום המדויק או המקורב של הטלפון רק בזמן שהיא פתוחה, כדי להציג אתכם במפת הטיול, לתת הוראות הגעה מהמקום שבו אתם נמצאים ולהציג באיזו עיר אתם. המיקום שלכם נשאר בטלפון: הוא אף פעם לא נשלח ל־White Glove Travel או לאף אחד אחר, אף פעם לא נשמר בשרתים שלנו, ואף פעם לא נעקב, משותף או נמכר. העיר ב״היום״ נמצאת בטלפון שלכם על ידי התאמת המיקום שלכם למקומות בטיול. מזג האוויר משתמש במסלול שלכם, לא במיקום שלכם. אפשר לבחור מדויק או מקורב, והכול עובד בשתי האפשרויות. הוא כבוי אלא אם תפעילו אותו, ואפשר לכבות אותו בכל עת בהגדרות ← פרטיות. מפת הטיול משורטטת עם MapLibre באמצעות אריחי OpenFreeMap, שמבוססים על נתוני OpenStreetMap (© התורמים ל־OpenStreetMap). הוראות ההגעה וקישור המפה של המלון פותחים את Google Maps עם היעד בלבד, אף פעם לא עם המיקום שלכם.",
        "מצלמה ומיקרופון. אתם יכולים לשלוח תמונות והודעות קוליות בשיחה של הטיול. האפליקציה מבקשת את המצלמה רק כשאתם מקישים כדי לצלם, ואת המיקרופון רק כשאתם מקישים כדי להקליט הודעה קולית. היא מקליטה רק בזמן שאתם מקליטים. כדי לשלוח תמונה שכבר נמצאת בטלפון, האפליקציה משתמשת בבורר התמונות של אנדרואיד: אתם בוחרים את התמונות שאתם רוצים, והאפליקציה אף פעם לא מקבלת גישה לשאר ספריית התמונות. תמונות והודעות קוליות שאתם שולחים נשמרות בשרתים שלנו עם הודעות הטיול, כדי שהאנשים באותה שיחה יוכלו לראות ולשמוע אותן, לפי אותם כללים כמו הודעות אחרות.",
        "התראות (רשות). אם תפעילו התראות, אנחנו שומרים את אסימון ה־push של הטלפון שלכם (מזהה מכשיר מ־Google Firebase Cloud Messaging) יחד עם אפשרויות ההתראה, השפה, אזור הזמן, גרסת האפליקציה והטיול שאליו נכנסתם, רק כדי להעביר הודעות צ׳אט חדשות, עדכוני טיול ושיחות נכנסות. אנחנו מוחקים אותו כשאתם מכבים התראות, מתנתקים או מוחקים את הנתונים שלכם. Google מעבירה את ההתראות, ולכן Google מקבלת את האסימון ואת מה שההתראה מציגה, שיכול לכלול את שם השולח ותצוגה מקדימה קצרה של הודעת צ׳אט.",
      ] },
      { title: "גרסאות אנדרואיד קודמות ואפליקציית הנסיעות בדפדפן", paras: [
        "מיקרופון. האפליקציה מבקשת את המיקרופון רק כשאתם מקישים כדי להקליט הודעה קולית בשיחה של הטיול, והיא מקליטה רק בזמן שאתם מקליטים. הודעה קולית שאתם שולחים נשמרת בשרתים שלנו עם הודעות הטיול כדי שהאנשים באותה שיחה יוכלו לשמוע אותה, והיא כפופה לאותם כללים כמו הודעות אחרות.",
        "מיקום. האפליקציה עשויה לבקש את המיקום שלכם כשאתם בוחרים לשתף מקום בשיחה של הטיול. המיקום של המכשיר ממקם את המפה במרכז כדי שתוכלו לבחור את הנקודה. האפליקציה לא עוקבת אחרי המיקום שלכם ברקע. רק המקום שאתם בוחרים לשלוח משותף עם הטיול ונשמר עם ההודעות שלו. המפה וחיפוש הכתובות במסך הזה מסופקים על ידי Google Maps, ולכן Google מקבלת את בקשות המפה והחיפוש האלה לפי מדיניות הפרטיות שלה.",
        "מצלמה. גרסאות אנדרואיד קודמות לא מבקשות את הרשאת המצלמה. עדיין אפשר לצרף לשיחה של הטיול תמונות או סרטונים שכבר נמצאים במכשיר.",
      ] },
    ] },
  ],
  deleteTitle: "מחיקת החשבון שלכם ב־White Glove Itineraries",
  deleteText: "כתבו לנו מהכתובת שבה אתם מתחברים. נאמת את הבקשה ונחזור אליכם בנוגע למחיקת החשבון והנתונים הקשורים אליו. אתם יכולים גם למחוק את החשבון בעצמכם, ולראות בדיוק מה נמחק, בדף",
  deleteLink: "מחיקת החשבון והנתונים שלכם",
  deleteMail: "בקשה למחיקת החשבון",
};
