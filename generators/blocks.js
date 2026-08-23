// Reusable TypeScript code-block generators used to compose test fixtures.

function interfaceBlock(name, numProps, rng) {
  const kinds = ["string", "number", "boolean", "string[]", "number[]", "Record<string, unknown>"];
  const props = [];
  for (let i = 0; i < numProps; i++) {
    const kind = kinds[Math.floor(rng() * kinds.length)];
    props.push(`  prop${i}${rng() > 0.3 ? "" : "?"}: ${kind};`);
  }
  return `export interface ${name} {\n${props.join("\n")}\n}`;
}

function genericChainAlias(name, depth) {
  // Builds a chain of generic conditional/mapped type wrappers, e.g.
  // type Wrap0<T> = { value: T };
  // type Wrap1<T> = Wrap0<T> extends { value: infer V } ? { value: V; tag: 1 } : never;
  const lines = [`type ${name}_0<T> = { value: T };`];
  for (let i = 1; i < depth; i++) {
    lines.push(
      `type ${name}_${i}<T> = ${name}_${i - 1}<T> extends { value: infer V } ? { value: V; tag: ${i} } : never;`
    );
  }
  return lines.join("\n");
}

function discriminatedUnionVariant(tag, numExtraProps) {
  const props = Array.from({ length: numExtraProps }, (_, i) => `  extra${i}: string;`).join("\n");
  return `{ kind: "variant${tag}"; id: number;\n${props}\n}`;
}

function overloadSet(fnName, count) {
  const sigs = [];
  for (let i = 0; i < count; i++) {
    sigs.push(`export function ${fnName}(arg: Overload${fnName}Arg${i}): Overload${fnName}Ret${i};`);
  }
  const types = [];
  for (let i = 0; i < count; i++) {
    types.push(`type Overload${fnName}Arg${i} = { tag: ${i}; value: string };`);
    types.push(`type Overload${fnName}Ret${i} = { tag: ${i}; result: number };`);
  }
  const impl = `export function ${fnName}(arg: any): any { return { tag: arg.tag, result: 0 }; }`;
  return [...types, ...sigs, impl].join("\n");
}

function templateLiteralUnion(name, groups) {
  // groups: array of arrays of string literals, cartesian-producted via TS template literal types.
  const parts = groups.map(
    (g, gi) => `type ${name}Part${gi} = ${g.map((s) => `"${s}"`).join(" | ")};`
  );
  const combined = `type ${name} = \`${groups.map((_, gi) => `\${${name}Part${gi}}`).join("_")}\`;`;
  return [...parts, combined].join("\n");
}

function mappedTypeChain(baseInterfaceName, name, depth) {
  const lines = [`type ${name}_0 = Partial<${baseInterfaceName}>;`];
  for (let i = 1; i < depth; i++) {
    lines.push(
      `type ${name}_${i} = { [K in keyof ${name}_${i - 1}]: ${name}_${i - 1}[K] extends object ? Readonly<${name}_${i - 1}[K]> : ${name}_${i - 1}[K] };`
    );
  }
  return lines.join("\n");
}

module.exports = {
  interfaceBlock,
  genericChainAlias,
  discriminatedUnionVariant,
  overloadSet,
  templateLiteralUnion,
  mappedTypeChain,
};
