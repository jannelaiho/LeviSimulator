import type { VenueData } from "../../types";

const FACE = "'Yuji Syuku', 'Hiragino Mincho ProN', 'Noto Serif JP', 'IPAPGothic', serif";

const KIND: Record<string, string> = {
  bar: "酒場",
  club: "踊り場",
  restaurant: "食堂",
  cafe: "喫茶",
  hotel: "旅館",
  shop: "売店",
  rental: "貸スキー",
  sauna: "共同浴場",
};

const NAME: Record<string, [string, string]> = {
  v0: ["酒場", "ウィンカリ"],
  v1: ["食堂", "コティポッツィ"],
  v2: ["旅館", "暴れ豚"],
  v3: ["踊り場", "暴れ豚"],
  v4: ["喫茶", "番人"],
  v5: ["食堂", "クライヴィ"],
  v6: ["食堂", "シヴァッカ"],
  v7: ["食堂", "二日酔い"],
  v8: ["酒場", "イーフク"],
  v9: ["食堂", "地平線"],
  v10: ["旅館", "迷路荘"],
  v11: ["洋食", "ビストロ"],
  v12: ["麦酒", "パニモ"],
  v13: ["食堂", "大空"],
  v14: ["旅館", "星の宿"],
  v15: ["旅館", "ケイロク"],
  v16: ["食堂", "リーヒミエス"],
  v17: ["石窯", "ピザ工場"],
  v18: ["踊り場", "タイガ"],
  v19: ["そば", "水車じいさん"],
  v20: ["軽食", "急行バーガー"],
  v21: ["喫茶", "こぶた"],
  v22: ["食堂", "見晴らし"],
  v23: ["軽食", "王様バーガー"],
  v24: ["喫茶", "カハヴェット"],
  v25: ["喫茶", "ゼロ"],
  v26: ["居酒屋", ""],
  v27: ["かに", "女王"],
  v28: ["居酒屋", "昔なじみ"],
  v29: ["パン", "サブヴェイ"],
  v30: ["食堂", "骨付き"],
  v31: ["食堂", ""],
  v32: ["お好み焼き", "馬小屋"],
  v33: ["居酒屋", "とんま村"],
  v34: ["酒場", "リフト"],
  v35: ["旅館", "シルッカの星"],
  v36: ["山頂食堂", "ウツー"],
  v37: ["旅館", "絶景"],
  v38: ["山荘", "一号"],
  v39: ["売店", "エーマート"],
  v40: ["踊り場", "暴れ豚"],
  v41: ["牛鍋", "ピフヴィ"],
  v42: ["旅館", "迷い人"],
  v43: ["貸スキー", ""],
  v44: ["共同浴場", ""],
};

const DYES = ["#22314f", "#22314f", "#7a2f24", "#3d3a36", "#5b4632", "#2f4a44"];

const pick = (id: string, n: number): number => {
  let h = 7;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % n;
};

const canvas = (w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!];
};

export function kanban(v: VenueData): HTMLCanvasElement {
  const [small, big] = NAME[v.id] ?? [KIND[v.kind] ?? "", v.name];
  const [, m] = canvas(8, 8);
  m.font = `84px ${FACE}`;
  const bigW = m.measureText(big).width;
  m.font = `${big ? 48 : 84}px ${FACE}`;
  const smallW = m.measureText(small).width;
  const [c, g] = canvas(Math.ceil(bigW + smallW + (big ? 110 : 90)), 128);
  g.fillStyle = "#6b4c33";
  g.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < 26; i++) {
    g.fillStyle = `rgba(30,16,6,${0.05 + 0.1 * Math.abs(Math.sin(i * 7.3))})`;
    g.fillRect(0, (i * 47) % 128, c.width, 1 + (i % 3));
  }
  g.strokeStyle = "#2a1b11";
  g.lineWidth = 12;
  g.strokeRect(0, 0, c.width, c.height);
  g.fillStyle = "#f0e6d0";
  g.textBaseline = "middle";
  g.font = `${big ? 48 : 84}px ${FACE}`;
  g.fillText(small, 40, big ? 72 : 68);
  g.font = `84px ${FACE}`;
  g.fillText(big, 40 + smallW + 30, 68);
  return c;
}

export function noren(v: VenueData): HTMLCanvasElement {
  const text = [...(v.kind === "sauna" ? "男湯女湯" : (NAME[v.id]?.[0] ?? KIND[v.kind] ?? "食堂").replace("お好み焼き", "お好み"))];
  const [c, g] = canvas(300, 128);
  g.fillStyle = v.kind === "sauna" ? "#22314f" : DYES[pick(v.id, DYES.length)];
  g.fillRect(0, 0, 300, 128);
  g.fillStyle = "rgba(255,255,255,0.05)";
  for (let y = 0; y < 128; y += 3) g.fillRect(0, y, 300, 1);
  const panels = Math.max(3, text.length);
  const w = 300 / panels;
  g.fillStyle = "#120c08";
  for (let i = 1; i < panels; i++) g.fillRect(i * w - 1.5, 26, 3, 102);
  g.fillRect(0, 0, 300, 7);
  g.fillStyle = "#efe8d8";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = `${Math.min(66, w * 0.82)}px ${FACE}`;
  text.forEach((ch, i) => g.fillText(ch, (i + 0.5 + (panels - text.length) / 2) * w, 72));
  return c;
}
