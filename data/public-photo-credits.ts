/**
 * Every photograph shown on a public White Glove Itineraries page, with what
 * its license asks for. Rendered by components/PhotoCredits.tsx at
 * /terms#photo-credits — the one place credits live (owner, 8 December 2026).
 *
 * KEPT SMALL ON PURPOSE. data/discovery-photos.generated.ts is 800 KB; the
 * Terms page must not load it just to credit eight pictures on a 10 ms CPU
 * budget. tests/photo-credits.test.ts fails if a picture used by the public
 * template cards is missing from this list or differs from the generated
 * record.
 */
export type PublicPhotoCredit = {
  id: string;
  title: string;
  author: string;
  license: string;
  licenseUrl: string;
  sourcePage: string;
  changes: string;
  where: string;
};

export const PUBLIC_PHOTO_CREDITS: readonly PublicPhotoCredit[] = [
  {
    "id": "home-lake-como",
    "title": "Bellagio, Lake Como, Italy (51180622244).jpg",
    "author": "Ray in Manila",
    "license": "CC BY 2.0",
    "licenseUrl": "https://creativecommons.org/licenses/by/2.0/",
    "sourcePage": "https://commons.wikimedia.org/wiki/File:Bellagio,_Lake_Como,_Italy_(51180622244).jpg",
    "changes": "Cropped, resized and converted to WebP; a dark gradient is laid over part of it. No generative alteration.",
    "where": "Home page, Lake Como"
  },
  {
    "id": "6b3dfec168bce48fdf0a120d582c1f832123c262",
    "title": "Trevi Fountain, Rome, Italy 2 - May 2007.jpg",
    "author": "Diliff",
    "license": "CC BY 3.0",
    "licenseUrl": "https://creativecommons.org/licenses/by/3.0",
    "sourcePage": "https://commons.wikimedia.org/wiki/File:Trevi_Fountain,_Rome,_Italy_2_-_May_2007.jpg",
    "changes": "Resized and converted to WebP; displayed with a responsive crop. No generative alteration.",
    "where": "Itinerary templates: Rome"
  },
  {
    "id": "9865b08776f7e905634dd3a65afcb0719a1bfba1",
    "title": "La Tour Eiffel vue de la Tour Saint-Jacques, Paris août 2014 (2).jpg",
    "author": "Yann Caradec from Paris, France",
    "license": "CC BY-SA 2.0",
    "licenseUrl": "https://creativecommons.org/licenses/by-sa/2.0",
    "sourcePage": "https://commons.wikimedia.org/wiki/File:La_Tour_Eiffel_vue_de_la_Tour_Saint-Jacques,_Paris_ao%C3%BBt_2014_(2).jpg",
    "changes": "Resized and converted to WebP; displayed with a responsive crop. No generative alteration.",
    "where": "Itinerary templates: Paris"
  },
  {
    "id": "25a4edbec6ebd332d79f2d30c6977a1d4ea5f5cd",
    "title": "London Skyline (125508655).jpeg",
    "author": "Ilya Grigorik",
    "license": "CC BY-SA 3.0",
    "licenseUrl": "https://creativecommons.org/licenses/by-sa/3.0",
    "sourcePage": "https://commons.wikimedia.org/wiki/File:London_Skyline_(125508655).jpeg",
    "changes": "Resized and converted to WebP; displayed with a responsive crop. No generative alteration.",
    "where": "Itinerary templates: London"
  },
  {
    "id": "575cc6b4dafb2fb872e1190b93e84c9d8367a148",
    "title": "Evening light over Barcelona.jpg",
    "author": "M McBey",
    "license": "CC BY 2.0",
    "licenseUrl": "https://creativecommons.org/licenses/by/2.0",
    "sourcePage": "https://commons.wikimedia.org/wiki/File:Evening_light_over_Barcelona.jpg",
    "changes": "Resized and converted to WebP; displayed with a responsive crop. No generative alteration.",
    "where": "Itinerary templates: Barcelona"
  },
  {
    "id": "502e8fd516cf103682e55dc7a9a6fa9c1f73ae6c",
    "title": "Löwendenkmal - panoramio.jpg",
    "author": "Валерий Дед",
    "license": "CC BY 3.0",
    "licenseUrl": "https://creativecommons.org/licenses/by/3.0",
    "sourcePage": "https://commons.wikimedia.org/wiki/File:L%C3%B6wendenkmal_-_panoramio.jpg",
    "changes": "Resized and converted to WebP; displayed with a responsive crop. No generative alteration.",
    "where": "Itinerary templates: Lucerne, Switzerland"
  },
  {
    "id": "bbeff0641da50717e645196cb478aabc27f8e83a",
    "title": "Sentiero del Viandante DSC 6340 (14020554463).jpg",
    "author": "Luca Casartelli",
    "license": "CC BY-SA 2.0",
    "licenseUrl": "https://creativecommons.org/licenses/by-sa/2.0",
    "sourcePage": "https://commons.wikimedia.org/wiki/File:Sentiero_del_Viandante_DSC_6340_(14020554463).jpg",
    "changes": "Resized and converted to WebP; displayed with a responsive crop. No generative alteration.",
    "where": "Itinerary templates: Lake Como"
  }
];
