export interface AppDefinition {
  id: string;
  name: string;
  productName: string;
  packageName: string;
  version: string;
  androidVersion?: string;
  installer: string | null;
  portableExe?: string;
  apk: string;
  extensions: string[];
  portable: boolean;
  description: string;
  iconKey: 'text' | 'table' | 'notes' | 'slides' | 'edit' | 'cut' | 'print';
  accent: string;
}

/** Muss mit electron/apps.cjs übereinstimmen. */
export const APPS: AppDefinition[] = [
  {
    id: 'nerotext',
    name: 'NeroText',
    productName: 'NeroText',
    packageName: 'app.nero.text',
    version: '2.0.3',
    androidVersion: '2.0.0',
    installer: 'NeroText-Setup-2.0.3.exe',
    apk: 'NeroText-2.0.0-android.apk',
    extensions: ['nerotext', 'docx'],
    portable: false,
    description: 'Textverarbeitung – Abschnitte, Fußnoten, Quellen, Serienbrief, DOCX/ODT/RTF/PDF.',
    iconKey: 'text',
    accent: '#00FF00',
  },
  {
    id: 'nerotabelle',
    name: 'NeroTabelle',
    productName: 'NeroTabelle',
    packageName: 'app.nero.tabelle',
    version: '2.0.3',
    androidVersion: '2.0.0',
    installer: 'NeroTabelle-Setup-2.0.3.exe',
    apk: 'NeroTabelle-2.0.0-android.apk',
    extensions: ['nerotabelle', 'xlsx', 'ods', 'csv', 'tsv', 'txt', 'json', 'xml'],
    portable: false,
    description: 'Tabellenkalkulation – 100+ Funktionen, dynamische Arrays, Analyse, Diagramme, XLSX/ODS.',
    iconKey: 'table',
    accent: '#00C8FF',
  },
  {
    id: 'neronotizen',
    name: 'NeroNotizen',
    productName: 'NeroNotizen',
    packageName: 'app.nero.notizen',
    version: '2.0.0',
    androidVersion: '2.0.0',
    installer: 'NeroNotizen-Setup-2.0.0.exe',
    apk: 'NeroNotizen-2.0.0-android.apk',
    extensions: ['neronotizen'],
    portable: false,
    description: 'Digitales Notizbuch – Aufgaben, Lernkarten, Papierkorb, Schutz, Zeichnen.',
    iconKey: 'notes',
    accent: '#FFB020',
  },
  {
    id: 'neroslides',
    name: 'NeroSlides',
    productName: 'NeroSlides',
    packageName: 'app.nero.slides',
    version: '2.0.3',
    androidVersion: '2.0.0',
    installer: 'NeroSlides-Setup-2.0.3.exe',
    apk: 'NeroSlides-2.0.0-android.apk',
    extensions: ['neroslides', 'pptx'],
    portable: false,
    description: 'Präsentationen – Master, Vorlagen, Animationen, Coach, PPTX/PDF.',
    iconKey: 'slides',
    accent: '#FF7AD9',
  },
  {
    id: 'neroedit',
    name: 'NeroEdit',
    productName: 'NeroEdit',
    packageName: 'app.nero.edit',
    version: '1.0.0',
    androidVersion: '1.0.0',
    installer: 'NeroEdit-Setup-1.0.0.exe',
    apk: 'NeroEdit-1.0.0-android.apk',
    extensions: ['neroedit'],
    portable: false,
    description: 'Bildbearbeitung – Ebenen, Auswahl, Pinsel, Filter, .neroedit.',
    iconKey: 'edit',
    accent: '#B37BFF',
  },
  {
    id: 'nerocut',
    name: 'NeroCut',
    productName: 'NeroCut',
    packageName: 'studio.nerocut.app',
    version: '0.3.1',
    androidVersion: '0.1.1',
    installer: null,
    portableExe: 'NeroCut-0.3.1-win-x64.exe',
    apk: 'NeroCut-0.1.1-android.apk',
    extensions: ['nerocut'],
    portable: true,
    description: 'KI-Videoschnitt – Multi-Track-Editor, Autopilot, lokale Analyse.',
    iconKey: 'cut',
    accent: '#FF5C35',
  },
  {
    id: 'neroprint',
    name: 'NeroPrint',
    productName: 'NeroPrint',
    packageName: 'app.neroprint.mobile',
    version: '1.1.0',
    androidVersion: '1.1.0',
    installer: 'NeroPrint-Setup-1.1.0.exe',
    apk: 'NeroPrint-1.1.0-android-debug.apk',
    extensions: ['neroprint-project', 'stl', '3mf', 'obj', 'glb'],
    portable: false,
    description: 'Foto zu 3D – Modellbearbeitung und 3D-Druckoptimierung, lokal und offline.',
    iconKey: 'print',
    accent: '#7CFF4D',
  },
];

export const APP_BY_ID: Record<string, AppDefinition> = Object.fromEntries(APPS.map((a) => [a.id, a]));

/** Dateiendungen, die aus einer App heraus geöffnet werden können. */
export function appForExtension(ext: string): AppDefinition | undefined {
  const e = ext.toLowerCase();
  return APPS.find((a) => a.extensions.includes(e));
}
