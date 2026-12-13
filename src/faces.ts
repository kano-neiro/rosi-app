// Face boxes on book pages, shared by the app (gen.ts) and the API worker.
export type Face = { id: string; box: [number, number, number]; oval: [number, number, number, number] }

// Keyed by page file name. box = x, y, size of the crop in page pixels (720 wide);
// oval = centre x, centre y, radius x, radius y as parts of the crop.
export const FACES: Record<string, Face> = {
  'aiaru_1_clean.jpg': { id: 'aiaru_1', box: [197, 195, 240], oval: [0.48, 0.54, 0.17, 0.24] },
  'aiaru_2.jpg': { id: 'aiaru_2', box: [225, 315, 240], oval: [0.5, 0.56, 0.18, 0.25] },
  'aiaru_3.jpg': { id: 'aiaru_3', box: [297, 377, 200], oval: [0.5, 0.5, 0.19, 0.23] },
  'aiaru_4.jpg': { id: 'aiaru_4', box: [283, 366, 200], oval: [0.5, 0.5, 0.19, 0.23] },
  'aiaru_5.jpg': { id: 'aiaru_5', box: [259, 577, 200], oval: [0.5, 0.5, 0.17, 0.2] },
  'aiaru_6.jpg': { id: 'aiaru_6', box: [250, 492, 200], oval: [0.5, 0.5, 0.17, 0.22] },
  'aiaru_7.jpg': { id: 'aiaru_7', box: [144, 410, 200], oval: [0.5, 0.5, 0.17, 0.22] },
  'aiaru_8.jpg': { id: 'aiaru_8', box: [186, 402, 200], oval: [0.5, 0.5, 0.17, 0.22] },
  'aiaru_9.jpg': { id: 'aiaru_9', box: [177, 468, 200], oval: [0.5, 0.5, 0.15, 0.2] },
  'szl_1.jpg': { id: 'szl_1', box: [88, 263, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'szc_1.jpg': { id: 'szc_1', box: [88, 263, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'szl_2.jpg': { id: 'szl_2', box: [103, 277, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'szc_2.jpg': { id: 'szc_2', box: [103, 277, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'szl_3.jpg': { id: 'szl_3', box: [106, 242, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'szc_3.jpg': { id: 'szc_3', box: [106, 242, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'szl_4.jpg': { id: 'szl_4', box: [112, 232, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'szc_4.jpg': { id: 'szc_4', box: [112, 232, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'szl_5.jpg': { id: 'szl_5', box: [120, 234, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'szc_5.jpg': { id: 'szc_5', box: [120, 234, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'szl_6.jpg': { id: 'szl_6', box: [104, 282, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'szc_6.jpg': { id: 'szc_6', box: [104, 282, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'szl_7.jpg': { id: 'szl_7', box: [70, 272, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'szc_7.jpg': { id: 'szc_7', box: [70, 272, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'szl_8.jpg': { id: 'szl_8', box: [182, 279, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'szc_8.jpg': { id: 'szc_8', box: [196, 290, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'bqg_2.jpg': { id: 'bqg_2', box: [215, 307, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'bqg_3.jpg': { id: 'bqg_3', box: [192, 285, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'bqg_4.jpg': { id: 'bqg_4', box: [197, 333, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'bqg_5.jpg': { id: 'bqg_5', box: [197, 307, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'bqg_6.jpg': { id: 'bqg_6', box: [185, 379, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'bqg_7.jpg': { id: 'bqg_7', box: [187, 339, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'bqg_8.jpg': { id: 'bqg_8', box: [210, 394, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'bqg_9.jpg': { id: 'bqg_9', box: [194, 444, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'sanzhar_cover_clean.jpg': { id: 'szcover', box: [135, 209, 280], oval: [0.5, 0.5, 0.22, 0.27] },
  'bqg_1_clean.jpg': { id: 'bqgcover', box: [114, 250, 320], oval: [0.5, 0.5, 0.23, 0.27] },
}

