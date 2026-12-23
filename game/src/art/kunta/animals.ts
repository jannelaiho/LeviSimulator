import type * as THREE from "three";
import { BONES } from "../../npc/beast/data";
import { replaced } from "./edit";
import { glsl, INKS } from "./inks";

const VARYINGS = `
varying vec4 vSlotsA;
varying vec4 vSlotsB;
flat varying float vCoatRow;
flat varying float vSnowy;`;

const COAT_GLSL = `
vec3 coatSlot( int slot, int row ) { return texelFetch( uBones, ivec2( ${BONES * 3} + slot, row ), 0 ).rgb; }
float coatTone( vec3 c ) { return dot( pow( c, vec3( 0.4545 ) ), vec3( 0.3, 0.55, 0.15 ) ); }
// a bright back with more blue than red is lying snow, not fur (the Yeti passes for a snowy spruce)
bool snowy( int row ) { vec3 c = coatSlot( 0, row ); return c.b > 0.7 && c.b > c.r; }
vec3 bodyColour( int row ) { return mix( coatSlot( 0, row ), coatSlot( 1, row ), 0.5 ); }`;

/** Flank, face and legs of nearly the body's tone become the body, so an animal is one ink with a few clear patches. */
const VERTEX_GLSL = `${VARYINGS}
${COAT_GLSL}
int coatPatch( int slot, int row ) {
  if ( slot != 1 && slot != 3 && slot != 4 ) return slot;
  return abs( coatTone( coatSlot( slot, row ) ) - coatTone( bodyColour( row ) ) ) < 0.2 ? 0 : slot;
}
vec4 slotShare( int from, int first, float share ) { return vec4( equal( ivec4( 0, 1, 2, 3 ) + first, ivec4( from ) ) ) * share; }
`;

const PATCHES = `vCoat = coatColor(aPaint);
int coatRow = int(aRow + 0.5);
bool isSnowy = snowy(coatRow);
int from = int(aPaint.x + 0.5), to = int(aPaint.y + 0.5);
if (!isSnowy) { from = coatPatch(from, coatRow); to = coatPatch(to, coatRow); }
float toShare = aPaint.z / 255.0;
vSlotsA = slotShare(from, 0, 1.0 - toShare) + slotShare(to, 0, toShare);
vSlotsB = slotShare(from, 4, 1.0 - toShare) + slotShare(to, 4, toShare);
vCoatRow = aRow;
vSnowy = isSnowy ? 1.0 : 0.0;`;

const FRAGMENT_GLSL = `uniform highp sampler2D uBones;
${VARYINGS}
${COAT_GLSL}
const vec3 YETI_FUR = vec3( 0.17, 0.08, 0.042 );
const vec3 PUTTY_FUR = pow( ${glsl(INKS.putty)}, vec3( 2.2 ) );
const vec3 BARK_FUR = pow( ${glsl(INKS.bark)}, vec3( 2.2 ) );
const vec3 WHITE_FUR = vec3( 0.62, 0.65, 0.62 );
vec3 stripCoat() {
  float share[ 8 ] = float[ 8 ]( vSlotsA.x, vSlotsA.y, vSlotsA.z, vSlotsA.w, vSlotsB.x, vSlotsB.y, vSlotsB.z, vSlotsB.w );
  int top = 0, row = int( vCoatRow + 0.5 );
  for ( int i = 1; i < 8; i ++ ) if ( share[ i ] > share[ top ] ) top = i;
  if ( vSnowy > 0.5 ) return top == 0 ? coatSlot( 0, row ) : top == 1 ? WHITE_FUR : top == 5 ? vec3( 0.013 ) : YETI_FUR;
  vec3 c = top == 0 ? bodyColour( row ) : coatSlot( top, row );
  float tone = dot( c, vec3( 0.3, 0.59, 0.11 ) );
  // white fur prints grey on the back and near the ground, or the animal and its feet are lost on the snow
  if ( tone > 0.5 && ( top == 0 || vFur.y < 0.3 ) && c.r < c.b * 1.3 ) return WHITE_FUR;
  if ( top == 0 && c.r > c.b * 1.5 ) c *= max( 1.0, 0.075 / tone );
  tone = dot( c, vec3( 0.3, 0.59, 0.11 ) );
  bool warm = c.r > c.b * ( top == 2 ? 1.3 : 1.4 );
  // the nearest ink to tan fur is ochre, and no dog is mustard yellow
  if ( warm && top != 6 && tone > 0.06 && c.g > c.r * 0.5 ) return tone > 0.2 ? PUTTY_FUR : BARK_FUR;
  if ( warm ) return max( mix( vec3( tone ), c, 1.5 ), 0.0 );
  // dark grey fur has no ink of its own, and the nearest one is green
  if ( top == 3 || tone > 0.4 ) return c;
  return tone < 0.07 ? vec3( 0.013 ) : vec3( 0.3, 0.33, 0.31 );
}
`;

export function drawAnimal(m: THREE.Material): void {
  const today = m.onBeforeCompile;
  const edit = (glsl: string, place: string, add: (found: string) => string) => replaced(glsl, "animal", place, add);
  m.onBeforeCompile = (sh, renderer) => {
    today.call(m, sh, renderer);
    sh.vertexShader = edit(sh.vertexShader, "void main() {", (main) => `${VERTEX_GLSL}\n${main}`);
    sh.vertexShader = edit(sh.vertexShader, "vCoat = coatColor(aPaint);", () => PATCHES);
    sh.fragmentShader = edit(sh.fragmentShader, "void main() {", (main) => `${FRAGMENT_GLSL}\n${main}`);
    sh.fragmentShader = edit(sh.fragmentShader, "furGrain(vCoat)", () => "stripCoat()");
  };
  m.customProgramCacheKey = () => "kunta-beast";
}
