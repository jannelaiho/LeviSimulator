/**
 * The title poster's picture: a low sun behind the Levi fell, spruces in front, printed in three inks.
 * The fell is the real skyline seen from the south: for every 8th column of public/world/height.bin, the highest
 * point along it, scaled to a 1000 x 120 box (y down). Regenerate it if the terrain grid changes.
 */
export const SKYLINE =
  "0,75 8,76 16,82 23,86 31,91 39,98 47,106 55,111 62,113 70,114 78,120 86,120 94,120 102,120 109,120 117,120 125,120 133,116 141,114 148,110 156,105 164,100 172,94 180,90 188,86 195,82 203,79 211,78 219,78 227,78 234,77 242,76 250,76 258,78 266,78 273,77 281,73 289,68 297,66 305,65 312,66 320,65 328,65 336,64 344,63 352,62 359,62 367,63 375,64 383,62 391,61 398,58 406,57 414,55 422,52 430,48 438,44 445,42 453,40 461,39 469,38 477,36 484,35 492,34 500,30 508,26 516,22 523,20 531,15 539,13 547,12 555,12 562,10 570,6 578,3 586,3 594,1 602,0 609,2 617,3 625,8 633,11 641,16 648,15 656,15 664,16 672,20 680,28 688,32 695,35 703,36 711,37 719,39 727,42 734,46 742,51 750,52 758,53 766,53 773,56 781,58 789,59 797,58 805,57 812,57 820,59 828,59 836,59 844,59 852,61 859,62 867,64 875,66 883,66 891,66 898,64 906,67 914,71 922,72 930,74 938,74 945,75 953,78 961,80 969,82 977,84 984,88 992,90 1000,90";

/** The picture as inline SVG, 520 x 300, cropped to its box from the bottom. */
export const posterArt = (cls: string): string =>
  `<svg class="${cls}" aria-hidden="true" viewBox="0 50 520 250" preserveAspectRatio="xMidYMax slice">` +
  `<circle class="sun" cx="384" cy="192" r="48"/>` +
  `<polygon class="fell" transform="translate(0 92) scale(.52 1.3)" points="${SKYLINE} 1000,160 0,160"/>` +
  `<g class="trees"><polygon points="24,300 42,232 60,300"/><polygon points="62,300 80,232 98,300"/><polygon points="108,300 126,232 144,300"/><polygon points="408,300 426,232 444,300"/><polygon points="452,300 470,232 488,300"/><polygon points="490,300 508,232 526,300"/></g></svg>`;
