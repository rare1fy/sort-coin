// Stable IDs go in saves. The first three rows are the everyday mixes.
export const scenes = {
  rain: ['雨夜窗边', '绵密雨声，水滴轻敲窗沿'],
  fire: ['壁炉小屋', '炉火低鸣，偶尔几声柴火轻响'],
  summer: ['夏日午后', '老风扇摇头，窗外蝉鸣'],
  sea: ['海边木屋', '浪花退入细沙，远处传来鸥鸣'],
  train: ['深夜列车', '车轮驶过接缝，车厢轻轻摇晃'],
  shop: ['老街钱庄', '门外是老街，手边是纸页声'],
  night: ['静谧夏夜', '草丛虫鸣，远处蛙声'],
  cafe: ['街角咖啡馆', '低声交谈，咖啡机冒着蒸汽'],
  stream: ['林间溪流', '溪水绕过石头，林间鸟鸣'],
  snow: ['雪夜书房', '隔窗风雪，屋里暖气低鸣'],
  space: ['太空舱', '舱内气流，远处机械回响'],
  deep: ['水下世界', '水流环绕，气泡缓缓上浮'],
} as const;

export type AmbienceScene = keyof typeof scenes;
export type Scene = AmbienceScene | 'off';
export type RoomVolume = 1 | 2 | 3;
export type RoomStatus = 'loading' | 'ready' | 'unavailable';
export const sceneIds = Object.keys(scenes) as AmbienceScene[];
export const isRoom = (id: unknown): id is AmbienceScene =>
  typeof id === 'string' && Object.prototype.hasOwnProperty.call(scenes, id);
export const isScene = (id: unknown): id is Scene => id === 'off' || isRoom(id);
export const isVolume = (v: unknown): v is RoomVolume => v === 1 || v === 2 || v === 3;
