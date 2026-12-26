import { useEffect, useReducer } from 'react';
import { subscribeAssets } from './model/assets';

/** Erzwingt ein Neuzeichnen, wenn Assets hinzukommen oder geladen werden. */
export function useAssetVersion(): number {
  const [version, bump] = useReducer((x: number) => x + 1, 0);
  useEffect(() => subscribeAssets(() => bump()), []);
  return version;
}
