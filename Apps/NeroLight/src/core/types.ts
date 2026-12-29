export type ProviderId = 'govee-lan' | 'govee-cloud' | 'wled' | 'hue' | 'homeassistant';

export type LightAction = 'power' | 'brightness' | 'color' | 'colorTemp';

export type ScreenMode = 'average' | 'dominant';

export interface LightCapabilities {
  power: boolean;
  brightness: boolean;
  color: boolean;
  colorTemp: boolean;
  colorTempMin: number;
  colorTempMax: number;
}

export interface LightState {
  power?: boolean;
  brightness?: number;
  color?: string;
  colorTempK?: number;
}

export interface LightDevice {
  id: string;
  provider: ProviderId;
  providerLabel: string;
  name: string;
  model: string;
  room: string;
  address: string;
  available: boolean;
  capabilities: LightCapabilities;
  state: LightState;
  detail?: string;
}

export interface ProviderStatus {
  provider: ProviderId;
  label: string;
  ok: boolean;
  skipped?: boolean;
  count: number;
  message: string;
}

export interface HueBridge {
  host: string;
  username: string;
}

export interface LightConfig {
  goveeApiKey: string;
  goveeLanHosts: string[];
  wledHosts: string[];
  hueBridges: HueBridge[];
  homeAssistant: {
    url: string;
    token: string;
  };
  selectedDevices: string[];
  screen: {
    displayId: string;
    mode: ScreenMode;
    intervalMs: number;
  };
}

export interface ScanResponse {
  ok: boolean;
  devices: LightDevice[];
  providers: ProviderStatus[];
  scannedAt: number;
  total?: number;
  error?: string;
}

export interface ControlResult {
  id: string;
  ok: boolean;
  message: string;
  state?: LightState;
}

export interface ControlResponse {
  ok: boolean;
  results: ControlResult[];
  error?: string;
}

export interface ConfigResponse {
  ok: boolean;
  config: LightConfig;
  error?: string;
}

export interface ScreenSource {
  id: string;
  label: string;
  width: number;
  height: number;
  primary: boolean;
}

export interface ScreenSample {
  ok: boolean;
  r?: number;
  g?: number;
  b?: number;
  hex?: string;
  error?: string;
}

export interface LightInfo {
  appId: string;
  productName: string;
  version: string;
  platform: string;
  electron?: string;
  node?: string;
  root?: string;
}

export interface HueDiscoverResponse {
  ok: boolean;
  bridges: string[];
  error?: string;
}

export interface HuePairResponse {
  ok: boolean;
  host?: string;
  username?: string;
  config?: LightConfig;
  error?: string;
}
