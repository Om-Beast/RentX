import SwaggerParser from "@apidevtools/swagger-parser";
import { fileURLToPath } from "node:url";
const path = fileURLToPath(new URL("../openapi.json", import.meta.url));
const spec = await SwaggerParser.validate(path);
console.log(
  `Validated OpenAPI ${spec.openapi} with ${Object.keys(spec.paths).length} paths.`,
);
