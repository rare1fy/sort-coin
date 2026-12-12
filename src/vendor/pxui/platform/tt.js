// platform/tt.js — Douyin (抖音) mini-game platform (explicit import when you do not want auto-detection).
import { createMinigamePlatform } from './minigame.js';
export const createTtPlatform = (opts) => createMinigamePlatform(tt, 'tt', opts);
