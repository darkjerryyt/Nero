import { kelvinToHex } from './color';
import type { LightAction, LightCapabilities, LightDevice, ProviderId } from './types';

export const PROVIDER_ORDER: ProviderId[] = ['govee-lan', 'govee-cloud', 'wled', 'hue', 'homeassistant'];

export const PROVIDER_META: Record<ProviderId, { label: string; short: string; color: string; description: string }> = {
  'govee-lan': {
    label: 'Govee LAN',
    short: 'Govee LAN',
    color: '#2DD4BF',
    description: 'Govee-Geräte direkt im lokalen Netzwerk (UDP, ohne Konto und ohne Govee Desktop).',
  },
  'govee-cloud': {
    label: 'Govee Cloud',
    short: 'Govee Cloud',
    color: '#38BDF8',
    description: 'Alle Govee-Geräte mit Power, Helligkeit, Farbe oder Farbtemperatur über den offiziellen Cloud-Zugang.',
  },
  wled: {
    label: 'WLED',
    short: 'WLED',
    color: '#A3E635',
    description: 'WLED-Controller und LED-Streifen über die lokale JSON-Schnittstelle.',
  },
  hue: {
    label: 'Philips Hue',
    short: 'Hue',
    color: '#F472B6',
    description: 'Hue-Leuchten über die lokale Bridge (Kopplungstaste und API-Benutzer).',
  },
  homeassistant: {
    label: 'Home Assistant',
    short: 'Home Assistant',
    color: '#60A5FA',
    description: 'Alle Licht-Entitäten aus Home Assistant – damit auch LIFX, Nanoleaf, Tuya, Shelly, Matter, Zigbee und mehr.',
  },
};

export const SCENES: {
  id: string;
  label: string;
  action: Extract<LightAction, 'color' | 'colorTemp'>;
  value: string | number;
  swatch: string;
}[] = [
  { id: 'warm', label: 'Warmweiß', action: 'colorTemp', value: 2700, swatch: kelvinToHex(2700) },
  { id: 'neutral', label: 'Neutralweiß', action: 'colorTemp', value: 4000, swatch: kelvinToHex(4000) },
  { id: 'daylight', label: 'Tageslicht', action: 'colorTemp', value: 6000, swatch: kelvinToHex(6000) },
  { id: 'sunset', label: 'Sonnenuntergang', action: 'color', value: '#FF6A3D', swatch: '#FF6A3D' },
  { id: 'ocean', label: 'Ozean', action: 'color', value: '#0A84FF', swatch: '#0A84FF' },
  { id: 'forest', label: 'Wald', action: 'color', value: '#22C55E', swatch: '#22C55E' },
  { id: 'lavender', label: 'Lavendel', action: 'color', value: '#9B6BFF', swatch: '#9B6BFF' },
  { id: 'rose', label: 'Rosé', action: 'color', value: '#FF5C9A', swatch: '#FF5C9A' },
  { id: 'ice', label: 'Eisblau', action: 'color', value: '#7DDBFF', swatch: '#7DDBFF' },
  { id: 'gold', label: 'Gold', action: 'color', value: '#FFC24D', swatch: '#FFC24D' },
  { id: 'fire', label: 'Feuer', action: 'color', value: '#FF3B2F', swatch: '#FF3B2F' },
  { id: 'berry', label: 'Beere', action: 'color', value: '#C026D3', swatch: '#C026D3' },
];

export function supportsAction(capabilities: LightCapabilities, action: LightAction): boolean {
  if (action === 'power') return !!capabilities.power;
  if (action === 'brightness') return !!capabilities.brightness;
  if (action === 'color') return !!capabilities.color;
  if (action === 'colorTemp') return !!capabilities.colorTemp;
  return false;
}

/** IDs der sichtbaren, ausgewählten Geräte, die die Aktion unterstützen. */
export function targetIdsForAction(
  devices: LightDevice[],
  selectedIds: Iterable<string>,
  action: LightAction,
): string[] {
  const selected = new Set(selectedIds);
  return devices
    .filter((d) => selected.has(d.id) && d.available && supportsAction(d.capabilities, action))
    .map((d) => d.id);
}

export function selectedDevices(devices: LightDevice[], selectedIds: Iterable<string>): LightDevice[] {
  const selected = new Set(selectedIds);
  return devices.filter((d) => selected.has(d.id));
}

export function filterDevices(devices: LightDevice[], query: string, provider: ProviderId | 'all'): LightDevice[] {
  const q = query.trim().toLowerCase();
  return devices.filter((d) => {
    if (provider !== 'all' && d.provider !== provider) return false;
    if (!q) return true;
    return [d.name, d.model, d.room, d.address, d.providerLabel, d.id].join(' ').toLowerCase().includes(q);
  });
}

export function providerCounts(devices: LightDevice[]): Record<ProviderId, number> {
  const counts: Record<ProviderId, number> = {
    'govee-lan': 0,
    'govee-cloud': 0,
    wled: 0,
    hue: 0,
    homeassistant: 0,
  };
  for (const d of devices) {
    if (d.provider in counts) counts[d.provider] += 1;
  }
  return counts;
}

export function capabilityLabels(capabilities: LightCapabilities): string[] {
  const labels: string[] = [];
  if (capabilities.power) labels.push('Ein/Aus');
  if (capabilities.brightness) labels.push('Helligkeit');
  if (capabilities.color) labels.push('Farbe');
  if (capabilities.colorTemp) labels.push('Weißton');
  return labels;
}

export function clampKelvin(kelvin: number, capabilities: LightCapabilities): number {
  const min = Number.isFinite(capabilities.colorTempMin) ? capabilities.colorTempMin : 2000;
  const max = Number.isFinite(capabilities.colorTempMax) ? capabilities.colorTempMax : 6500;
  return Math.round(Math.min(Math.max(kelvin, min), max));
}

export function stateSummary(device: LightDevice): string {
  const s = device.state || {};
  if (!device.available) return 'Nicht erreichbar';
  const parts: string[] = [];
  if (s.power === false) return 'Aus';
  if (s.power === true) parts.push('An');
  if (typeof s.brightness === 'number') parts.push(`${Math.round(s.brightness)} %`);
  if (s.colorTempK) parts.push(`${Math.round(s.colorTempK)} K`);
  else if (s.color) parts.push(String(s.color).toUpperCase());
  return parts.length ? parts.join(' · ') : 'Status unbekannt';
}
