import type { Role } from "@/server/db/schema";

// Content of "Ayuda" (spec 029). Pure: also read by scripts/manual-shots.mts, which takes each `shot`.
// Labels in quotes must match the screen exactly. Guides "T" (everyone) never show or mention costs.

/**
 * A screenshot: `url` opened as the first active user of `as` (null = signed out). The script fills `{hojaPreparando}`, `{hojaCerrada}`
 * (last sheet in that state) and `{pedidoPendiente}` (a pending order) from the demo data.
 * `click`: CSS selectors or `text=<exact label>` tapped in order (to open a form). `scroll`: brought into view before the shot.
 */
export type Shot = { file: string; url: string; as: Role | null; click?: string[]; scroll?: string; offline?: boolean };
export type Guide = {
  id: string;
  title: string;
  /** "D" = owner only; "T" = everyone (shots taken as REPARTIDOR). */
  who: "D" | "T";
  /** Screen of the guide: hidden for the user → guide hidden. */
  href?: string;
  purpose: string;
  steps: { text: string; shot?: Shot }[];
  tips: string[];
};

const D = "DUENO" as const;
const R = "REPARTIDOR" as const;

export const GUIDES: Guide[] = [
  {
    id: "entrar",
    title: "Entrar con tu PIN e instalar la app",
    who: "T",
    href: "/login",
    purpose: "Entrar con tu nombre y tu PIN, y tener la app en el celular como un ícono más.",
    steps: [
      { text: "Abre la app y toca tu nombre.", shot: { file: "entrar.webp", url: "/login", as: null } },
      { text: "Escribe tu PIN (4 a 6 números)." },
      { text: "Toca «Entrar»." },
      { text: "Android: en Chrome toca el menú ⋮ y luego «Instalar app»." },
      { text: "iPhone: en Safari toca Compartir y luego «Agregar a inicio»." },
      { text: "Desde ahora abre la app con el ícono Yaeli Ruta." },
    ],
    tips: [
      "«PIN incorrecto»: revisa los números y prueba otra vez.",
      "Después de 5 PIN equivocados el usuario se bloquea 15 minutos; espera y vuelve a probar.",
      "¿Olvidaste tu PIN? Pídele al administrador que te lo cambie.",
    ],
  },
  {
    id: "inicio",
    title: "Inicio: qué atender hoy",
    who: "D",
    href: "/",
    purpose: "Ver de un vistazo lo que vence, las entregas de hoy, lo que falta pedir y lo que te deben.",
    steps: [
      { text: "Toca Inicio en la barra de abajo.", shot: { file: "inicio.webp", url: "/", as: D } },
      { text: "Mira la tarjeta «Por vencer y vencidos»; tócala para ver los lotes." },
      { text: "Usa los botones «Nuevo pedido», «Pedir a proveedor» o «Salir a repartir» para empezar el día." },
      { text: "Baja hasta «Necesita atención» y toca la fila que tenga número." },
    ],
    tips: ["Una fila con «Todo bien» no necesita nada.", "Si no ves una tarjeta, ese menú está oculto para tu usuario (Ajustes › Menús)."],
  },
  {
    id: "avisos",
    title: "Avisos en el celular",
    who: "D",
    href: "/",
    purpose: "Recibir cada mañana a las 7:00 un aviso si hay lotes por vencer o productos por acabarse.",
    steps: [
      {
        text: "En Inicio baja hasta «Avisos en el celular».",
        shot: { file: "avisos.webp", url: "/", as: D, scroll: "text=Avisos en el celular" },
      },
      { text: "Toca «Activar avisos»." },
      { text: "Acepta el permiso que pide el celular." },
      { text: "Toca «Probar aviso» para ver que llega." },
      { text: "Para dejar de recibirlos, toca «Desactivar»." },
    ],
    tips: [
      "iPhone: solo funciona con la app instalada (Compartir › «Agregar a inicio») y abierta desde el ícono.",
      "«Bloqueaste los avisos»: actívalos en Ajustes del celular › Notificaciones, o en el candado junto a la dirección (Android).",
      "Al tocar «Salir» ese celular deja de recibir avisos.",
    ],
  },
  {
    id: "productos",
    title: "Registrar un producto y sus precios",
    who: "D",
    href: "/productos",
    purpose: "Dar de alta un producto con su costo, su % de ganancia y el precio de cada presentación.",
    steps: [
      { text: "En Productos toca «+ Nuevo».", shot: { file: "productos.webp", url: "/productos/nuevo", as: D } },
      { text: "Escribe el «Nombre del producto» y elige la «Categoría»." },
      { text: "Elige el «Proveedor»." },
      { text: "Escribe el «Costo S/»; el «Precio S/» sale con tu «% de ganancia»." },
      { text: "Si también lo vendes por caja, toca «+ Agregar caja / display» y escribe cuántas trae." },
      { text: "Toca «Guardar»." },
    ],
    tips: [
      "«Ganas X%» en ámbar: el precio quedó por debajo de tu % de ganancia.",
      "El peso (kg) es opcional, pero sirve para calcular el flete y la carga del vehículo.",
    ],
  },
  {
    id: "catalogo",
    title: "Catálogo para clientes",
    who: "D",
    href: "/productos/catalogo",
    purpose: "Armar imágenes con las fotos de tus productos, sin precios, para mandarlas por WhatsApp.",
    steps: [
      { text: "En Productos toca «Catálogo para clientes».", shot: { file: "catalogo.webp", url: "/productos/catalogo", as: D } },
      { text: "En «1. Categorías» marca las que quieres mandar." },
      { text: "En «2. Diseño» elige Clásico, Color o Cuadrícula." },
      { text: "Toca «Ver catálogo» y revisa las imágenes." },
      { text: "Toca «Enviar» y elige WhatsApp." },
    ],
    tips: [
      "Solo salen productos con foto: toca «Completar fotos» para agregar las que faltan.",
      "Escribe tu número en «WhatsApp para pedidos» para que salga en las imágenes.",
    ],
  },
  {
    id: "llego",
    title: "Llegó mercadería",
    who: "D",
    href: "/recepciones/nueva",
    purpose: "Sumar al stock lo que llegó del proveedor, con su piso, lote y vencimiento.",
    steps: [
      { text: "En Almacén toca «Llegó mercadería».", shot: { file: "llego.webp", url: "/recepciones/nueva", as: D } },
      { text: "Toca «📷 Leer factura (foto o PDF)» y toma la foto, o busca cada producto a mano." },
      { text: "Escribe el «Proveedor»." },
      { text: "En cada producto revisa la «Cantidad» y el empaque en «De»." },
      { text: "Escribe la fecha en «Vence (si tiene)»." },
      { text: "Elige el piso en «Dónde lo guardas»." },
      { text: "Toca «Guardar»." },
    ],
    tips: [
      "«Total en el documento … no cuadra»: revisa cantidades y costos contra la factura.",
      "«Falta elegir el producto»: busca el producto correcto en esa línea.",
      "¿Ya lo tenías en el almacén antes de usar la app? Elige «Ya lo tengo».",
    ],
  },
  {
    id: "stock",
    title: "Stock y traslados entre pisos",
    who: "D",
    href: "/stock",
    purpose: "Ver cuánto queda de cada producto, lo que está bajo y por dónde se movió.",
    steps: [
      { text: "En Almacén toca «Stock».", shot: { file: "stock.webp", url: "/stock", as: D } },
      { text: "Busca el producto o toca «Stock bajo» para ver solo lo que falta." },
      { text: "Toca un producto para ver su detalle." },
      { text: "Toca «Ver movimientos» para ver entradas, ventas y traslados." },
    ],
    tips: [
      "Los traslados entre pisos y el vehículo se hacen solos al «Cargar vehículo» y al «Cerrar ruta».",
      "Un producto «Sin stock» no se puede entregar: registra lo que llegó en «Llegó mercadería».",
    ],
  },
  {
    id: "vencer",
    title: "Por vencer",
    who: "D",
    href: "/vencimientos",
    purpose: "Saber qué lotes vencen pronto para venderlos primero o sacarlos del almacén.",
    steps: [
      { text: "En Almacén toca «Por vencer».", shot: { file: "vencer.webp", url: "/vencimientos", as: D } },
      { text: "Toca un piso para ver solo lo que hay ahí." },
      { text: "Saca del almacén lo que está en «Vencidos»." },
      { text: "Ofrece primero lo que está en «En 30 días»." },
    ],
    tips: ["«Nada por vencer en 90 días» quiere decir que todo está bien."],
  },
  {
    id: "proveedor",
    title: "Pedir a proveedor",
    who: "D",
    href: "/compras",
    purpose: "Pedir lo que falta a cada proveedor por WhatsApp y guardar la lista para recibirla después.",
    steps: [
      { text: "En Almacén toca «Pedir a proveedor».", shot: { file: "proveedor.webp", url: "/compras", as: D } },
      { text: "En «Lo que falta, por proveedor» toca «Enviar por WhatsApp»." },
      { text: "Toca «Crear lista» para guardar el pedido." },
      { text: "Revisa cantidades y toca «Guardar lista»." },
      { text: "Cuando llegue, abre la lista y toca «Llegó mercadería»." },
    ],
    tips: ["«Todo tiene stock»: no falta nada.", "Un producto sin proveedor no aparece aquí: asígnale uno en Productos."],
  },
  {
    id: "clientes",
    title: "Clientes, rutas y precios especiales",
    who: "D",
    href: "/clientes",
    purpose: "Tener a cada cliente en su ruta y darle un precio distinto en algún producto.",
    steps: [
      { text: "En Ventas toca «Clientes».", shot: { file: "clientes.webp", url: "/clientes", as: D } },
      { text: "Toca «Rutas» para crear una ruta con sus «Días de visita»." },
      { text: "Toca «+ Nuevo», llena «Nombre», «Teléfono» y «Ruta»." },
      { text: "Toca «Crear cliente»." },
      { text: "Para un precio especial, toca el nombre del cliente." },
      { text: "En «Precios especiales» busca el producto, escribe el «Precio especial (S/)» y toca «Guardar precio»." },
    ],
    tips: ["«Primero crea una ruta»: cada cliente necesita una ruta.", "Las flechas ordenan a los clientes en el orden de visita."],
  },
  {
    id: "cobrar",
    title: "Fiado y registrar cobro en la oficina",
    who: "D",
    href: "/deudores",
    purpose: "Ver quién te debe y anotar lo que te paga en la oficina.",
    steps: [
      { text: "En Clientes toca «Deudores».", shot: { file: "cobrar.webp", url: "/deudores", as: D } },
      { text: "Busca al cliente y toca «Cobrar».", shot: { file: "cobrar-2.webp", url: "/deudores", as: D, click: ["text=Cobrar"] } },
      { text: "En «Registrar cobro» escribe el «Monto S/»." },
      { text: "Elige el medio de pago." },
      { text: "Toca «Cobrar»." },
    ],
    tips: [
      "«El cliente debe S/ X»: no puedes cobrar más de lo que debe.",
      "Deudas de antes de usar la app: toca «Cargar deuda inicial».",
      "«Más de 60 días»: cóbrale ya.",
    ],
  },
  {
    id: "pedido",
    title: "Anotar un pedido (cliente llamó)",
    who: "D",
    href: "/pedidos/nuevo",
    purpose: "Anotar lo que pide un cliente para entregarlo en su ruta.",
    steps: [
      { text: "Toca «Nuevo pedido» en Inicio.", shot: { file: "pedido.webp", url: "/pedidos/nuevo", as: D } },
      { text: "Busca al cliente por nombre o teléfono y tócalo." },
      { text: "Toca «Repetir último pedido» o busca cada producto." },
      { text: "Ajusta la cantidad con − y +." },
      { text: "Toca «Guardar pedido»." },
    ],
    tips: [
      "«Falta stock»: puedes guardar igual, pero registra lo que llegue antes de cargar.",
      "«Con este pedido pasa su límite»: el cliente debe más de su límite de crédito.",
      "«No se encontró»: crea primero al cliente en Clientes.",
    ],
  },
  {
    id: "hoja",
    title: "Armar la hoja de ruta y elegir quién reparte",
    who: "D",
    href: "/reparto",
    purpose: "Juntar los pedidos de una ruta en una hoja y decir quién la reparte.",
    steps: [
      { text: "En Inicio toca «Salir a repartir».", shot: { file: "hoja.webp", url: "/reparto", as: D } },
      { text: "En «Armar hoja de ruta» elige «Ruta», «Fecha» y «Vehículo»." },
      { text: "Toca «Crear hoja»." },
      { text: "En «Quién reparte» elige al repartidor, o «Yo (dueño)»." },
      { text: "En «Otros pedidos pendientes de la ruta» toca «Agregar» en los que van." },
    ],
    tips: ["El repartidor ve la hoja en «Mi ruta de hoy» solo si lo eliges en «Quién reparte»."],
  },
  {
    id: "cargar",
    title: "Lista para cargar y Cargar vehículo",
    who: "D",
    href: "/reparto",
    purpose: "Saber qué sacar de cada piso y pasar la carga al vehículo, paso a paso: 1 Armar, 2 Cargar, 3 Entregar, 4 Cerrar ruta.",
    steps: [
      {
        text: "Abre la hoja de ruta: arriba ves los pasos Armar, Cargar, Entregar y Cerrar ruta.",
        shot: { file: "cargar.webp", url: "/reparto/{hojaPreparando}", as: D },
      },
      { text: "Saca de cada piso lo que dice la «Lista para cargar»." },
      { text: "Toca «Cargar vehículo»." },
      { text: "Confirma con «Sí, cargar»." },
    ],
    tips: [
      "«Falta»: no hay stock suficiente; registra lo que llegó o quita el pedido.",
      "«Pasa la capacidad del vehículo»: quita pedidos o usa otro vehículo.",
      "¿Te equivocaste? En «Ver carga del vehículo» toca «Devolver al almacén».",
    ],
  },
  {
    id: "entregar-oficina",
    title: "Entregar y cobrar desde la oficina",
    who: "D",
    href: "/pedidos",
    purpose: "Registrar que entregaste un pedido y cuánto te pagaron, con señal.",
    steps: [
      {
        text: "En Pedidos toca el pedido y luego «Entregar».",
        shot: { file: "entregar-oficina.webp", url: "/pedidos/{pedidoPendiente}/entregar", as: D },
      },
      { text: "Si entregaste menos, baja la cantidad con −." },
      { text: "Escribe lo que pagó en «Pagó ahora S/» (vacío = fiado)." },
      { text: "Elige el medio de pago." },
      { text: "Toca «Confirmar entrega»." },
    ],
    tips: ["«Quedará debiendo»: lo que no pagó pasa a su cuenta.", "Toca «Entregar todo» para volver a las cantidades pedidas."],
  },
  {
    id: "cerrar",
    title: "Cerrar ruta",
    who: "D",
    href: "/reparto",
    purpose: "Al volver, devolver lo que sobró al almacén y cuadrar el efectivo.",
    steps: [
      {
        text: "Abre la hoja de ruta «En ruta»; al cerrarla queda así, con todo en ✓.",
        shot: { file: "cerrar.webp", url: "/reparto/{hojaCerrada}", as: D },
      },
      { text: "Entrega o deja pendientes los pedidos de «Por entregar»." },
      { text: "Cuenta el efectivo y escríbelo en «Efectivo entregado (S/)»." },
      { text: "Toca «Cerrar ruta»." },
      { text: "Confirma con «Sí, cerrar ruta»." },
    ],
    tips: [
      "«Diferencia» distinta de S/ 0.00: falta o sobra efectivo.",
      "Lo que queda en «Sobrante del vehículo» vuelve solo a su piso.",
      "Antes de cerrar, pide al repartidor que suba sus entregas («Subir ahora»).",
    ],
  },
  {
    id: "usuarios",
    title: "Usuarios, PIN y menús",
    who: "D",
    href: "/usuarios",
    purpose: "Crear a tu repartidor, cambiar un PIN y elegir qué pantallas ve cada uno.",
    steps: [
      { text: "En Más › Ajustes toca «Usuarios y PIN».", shot: { file: "usuarios.webp", url: "/usuarios", as: D } },
      { text: "En «Nuevo usuario» escribe el «Nombre», elige el «Rol» y el «PIN (4 a 6 números)»." },
      { text: "Toca «Crear usuario»." },
      { text: "Para cambiar un PIN toca «Cambiar PIN», escribe el «Nuevo PIN» y toca «OK»." },
      { text: "Para elegir pantallas, en Ajustes toca «Menús», elige al usuario, marca y toca «Guardar»." },
    ],
    tips: ["Un celular perdido: toca «Cerrar sesiones» en ese usuario.", "«Desactivar» impide entrar sin borrar su historial."],
  },
  {
    id: "mi-ruta",
    title: "Mi ruta de hoy",
    who: "T",
    href: "/mi-ruta",
    purpose: "Ver tus clientes y pedidos del día, también sin señal.",
    steps: [
      { text: "Con señal, antes de salir, toca «Mi ruta de hoy».", shot: { file: "mi-ruta.webp", url: "/mi-ruta", as: R } },
      { text: "Toca «Actualizar» y espera que diga «Descargado a las …»." },
      { text: "Toca «Carga del vehículo» para ver lo que llevas." },
      { text: "Sigue a los clientes en el orden de la lista." },
    ],
    tips: [
      "«No tienes hoja de ruta para hoy»: pide al dueño que te elija en «Quién reparte».",
      "«Descarga tu hoja con señal antes de salir»: no descargaste antes de perder la señal.",
    ],
  },
  {
    id: "entregar",
    title: "Entregar y cobrar en la ruta",
    who: "T",
    href: "/mi-ruta",
    purpose: "Anotar la entrega y lo que te pagó el cliente, con o sin señal.",
    steps: [
      {
        text: "En «Mi ruta de hoy» toca «Entregar» en el pedido del cliente.",
        shot: { file: "entregar.webp", url: "/mi-ruta", as: R, click: ["text=Entregar"] },
      },
      { text: "Si entregaste menos, baja la cantidad con −." },
      { text: "Escribe lo que pagó en «Pagó (S/)» (vacío = fiado)." },
      { text: "Elige el medio de pago." },
      { text: "Toca «Confirmar entrega»." },
    ],
    tips: [
      "«Entregado (por subir)»: está guardado en el celular y se sube cuando hay señal.",
      "«Quedará debiendo»: lo que no pagó queda en su cuenta.",
    ],
  },
  {
    id: "sin-senal",
    title: "Sin señal",
    who: "T",
    href: "/mi-ruta",
    purpose: "Seguir entregando y cobrando sin señal; todo se sube solo cuando vuelve.",
    steps: [
      {
        text: "Sin señal verás «Sin señal» arriba; entrega y cobra igual.",
        shot: { file: "sin-senal.webp", url: "/mi-ruta", as: R, offline: true },
      },
      { text: "Lo guardado se cuenta en «N por subir»." },
      { text: "Cuando vuelva la señal, toca «Subir ahora»." },
      { text: "Si sale «No se pudieron subir», lee el motivo y toca «Entendido»." },
    ],
    tips: [
      "No salgas con «Salir» si tienes cosas por subir: se pierden.",
      "«Sesión vencida»: entra con tu PIN para subir lo guardado.",
      "Sin señal solo funciona «Mi ruta de hoy» (y esta Ayuda si la abriste antes).",
    ],
  },
  {
    id: "pedido-ruta",
    title: "Tomar un pedido en la ruta",
    who: "D",
    href: "/pedidos/nuevo",
    purpose: "Anotar el pedido de un cliente en la ruta, con o sin señal.",
    steps: [
      {
        text: "En «Mi ruta de hoy» toca «Nuevo pedido».",
        shot: { file: "pedido-ruta.webp", url: "/mi-ruta", as: D, click: ["text=Nuevo pedido"] },
      },
      { text: "Busca al cliente y tócalo." },
      { text: "Busca cada producto y ajusta la cantidad con − y +." },
      { text: "Toca «Guardar pedido»." },
    ],
    tips: ["El pedido se ve en «Pedidos tomados hoy» con «Por subir» hasta que haya señal.", "Al subir, el precio final es el del sistema."],
  },
  {
    id: "cobrar-deuda",
    title: "Cobrar deuda en la ruta",
    who: "T",
    href: "/mi-ruta",
    purpose: "Cobrar a un cliente que debe, aunque hoy no tenga pedido, con o sin señal.",
    steps: [
      {
        text: "En «Mi ruta de hoy» toca «Cobrar deuda».",
        shot: { file: "cobrar-deuda.webp", url: "/mi-ruta", as: R, click: ["text=Cobrar deuda"] },
      },
      { text: "Busca al cliente y tócalo." },
      { text: "Escribe el «Monto S/»." },
      { text: "Elige el medio de pago (Efectivo, Yape, Plin o Transferencia)." },
      { text: "Toca «Guardar cobro»." },
    ],
    tips: [
      "El repartidor solo cobra a clientes de las rutas de sus hojas «En ruta».",
      "«El cliente debe S/ X»: no puedes cobrar más de lo que debe.",
      "«La hoja ya se liquidó»: el dueño registra ese cobro desde Clientes.",
      "El cobro sale en «Cobros de hoy» con «Por subir» hasta que haya señal.",
    ],
  },
  {
    id: "salir",
    title: "Salir",
    who: "T",
    purpose: "Cerrar tu sesión en este celular, por ejemplo si otro lo va a usar.",
    steps: [
      { text: "Toca «Salir» arriba a la derecha.", shot: { file: "salir.webp", url: "/stock", as: R } },
      { text: "Si avisa «Tienes N cosas sin subir», toca «No, volver» y súbelas primero con «Subir ahora»." },
    ],
    tips: ["Al salir se borran del celular la hoja guardada y esta Ayuda.", "«Salir igual» pierde lo que no subiste."],
  },
];
