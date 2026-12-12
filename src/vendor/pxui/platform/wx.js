// platform/wx.js — WeChat mini-game platform (explicit import when you do not want auto-detection).
import { createMinigamePlatform } from './minigame.js';
export const createWxPlatform = (opts) => createMinigamePlatform(wx, 'wx', opts);
