/**
 * Точка входа для страницы студии: всё, что нужно странице из движка, одним объектом window.StudioEngine.
 * Собирается скриптом scripts/build-studio.js в одну строку и вставляется в страницу.
 */
import * as dsp from './dsp';
import * as gen from './gen';
import { normalizeTrackMetadataField, parseStudioProjectText } from './project-format';

const StudioEngine = { ...dsp, ...gen, normalizeTrackMetadataField, parseStudioProjectText };
export type StudioEngineApi = typeof StudioEngine;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).StudioEngine = StudioEngine;
