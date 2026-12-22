import { useArtStyle } from "../../src/art/hooks";
import { flattenBuilding } from "../../src/art/kunta/buildings";

useArtStyle({ models: { bendBuilding: flattenBuilding } });
