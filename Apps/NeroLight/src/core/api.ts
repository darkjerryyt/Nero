import { desktopInvoke } from '@nero/platform';
import type {
  ConfigResponse,
  ControlResponse,
  HueDiscoverResponse,
  HuePairResponse,
  LightConfig,
  LightInfo,
  ScanResponse,
  ScreenSample,
  ScreenSource,
} from './types';

function invoke<T>(name: string, payload?: unknown): Promise<T> {
  return desktopInvoke<T>(`nero:light:${name}`, payload);
}

export const api = {
  info: () => invoke<LightInfo>('info'),
  configGet: () => invoke<ConfigResponse>('config-get'),
  configSet: (patch: Partial<LightConfig>) => invoke<ConfigResponse>('config-set', patch),
  scan: (providers?: string[]) => invoke<ScanResponse>('scan', providers ? { providers } : {}),
  control: (ids: string[], action: string, value: boolean | number | string) =>
    invoke<ControlResponse>('control', { ids, action, value }),
  hueDiscover: () => invoke<HueDiscoverResponse>('hue-discover'),
  huePair: (host: string) => invoke<HuePairResponse>('hue-pair', { host }),
  screenSources: () => invoke<{ ok: boolean; displays: ScreenSource[]; error?: string }>('screen-sources'),
  screenSample: (displayId: string, mode: 'average' | 'dominant') =>
    invoke<ScreenSample>('screen-sample', { displayId, mode }),
};
