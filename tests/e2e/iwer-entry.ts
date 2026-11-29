// Wird zu einem IIFE gebündelt und per addInitScript VOR der App geladen: simulierte Quest 3 inkl. Raumdaten.
import { XRDevice, metaQuest3 } from 'iwer';
import { SyntheticEnvironmentModule } from '@iwer/sem';

const device = new XRDevice(metaQuest3);
device.installRuntime({ forceInstall: true }); // Headless-Chromium hat ein natives navigator.xr
device.installSEM(SyntheticEnvironmentModule as any);
device.position.set(0, 1.6, 0);
(window as any).__iwer = { device };
