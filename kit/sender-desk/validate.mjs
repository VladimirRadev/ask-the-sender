// Check a Sender Desk folder before publishing it.
//
// Usage:
//   node validate.mjs <desk folder> [<desk folder> ...]
//
// It reads agent-manifest.json, the sender-facts.json the manifest names in
// "sender_facts", and .well-known/sender-desk.json, and checks them against
// sender-facts.schema.json and the domain proof rule. It exits with code 1 on any error.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCHEMA = JSON.parse(await readFile(new URL("./sender-facts.schema.json", import.meta.url), "utf8"));

/**
 * Check a value against the small part of JSON Schema that sender-facts.schema.json uses.
 *
 * :param value: The value to check.
 * :param schema: The schema, or one of its sub-schemas.
 * :param where: The value's path, for messages.
 * :return: The error messages; empty when the value passes.
 */
function check(value, schema, where) {
  const errors = [];
  const type = Array.isArray(value) ? "array" : value === null ? "null" : typeof value;
  if ("const" in schema && value !== schema.const) {
    return [`${where} must be ${JSON.stringify(schema.const)}.`];
  }
  if (schema.type && schema.type !== type) {
    return [`${where} must be ${schema.type === "array" ? "an array" : `a ${schema.type}`}.`];
  }
  if (type === "object") {
    for (const key of schema.required || []) {
      if (!(key in value)) {
        errors.push(`${where}.${key} is missing.`);
      }
    }
    for (const [key, item] of Object.entries(value)) {
      if (schema.properties?.[key]) {
        errors.push(...check(item, schema.properties[key], `${where}.${key}`));
      } else if (schema.additionalProperties === false) {
        errors.push(`${where}.${key} is not allowed.`);
      }
    }
  }
  if (type === "array") {
    if (value.length < (schema.minItems || 0)) {
      errors.push(`${where} needs at least ${schema.minItems} item(s).`);
    }
    if (value.length > (schema.maxItems ?? Infinity)) {
      errors.push(`${where} has more than ${schema.maxItems} items.`);
    }
    if (schema.uniqueItems && new Set(value).size !== value.length) {
      errors.push(`${where} lists an item twice.`);
    }
    value.forEach((item, index) => errors.push(...check(item, schema.items || {}, `${where}[${index}]`)));
  }
  if (type === "string") {
    if (value.length < (schema.minLength || 0) || value.length > (schema.maxLength ?? Infinity)) {
      errors.push(`${where} must have ${schema.minLength || 0} to ${schema.maxLength} characters.`);
    }
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) {
      errors.push(`${where} "${value}" does not have the expected form.`);
    }
  }
  return errors;
}

/**
 * Check sender facts against the schema, and that the desk and report pages are on one
 * of the listed domains.
 *
 * :param facts: The parsed sender-facts.json.
 * :return: The error messages; empty when the facts pass.
 */
export function validateFacts(facts) {
  const errors = check(facts, SCHEMA, "sender-facts.json");
  if (errors.length) {
    return errors;
  }
  for (const key of ["desk", "report"]) {
    const host = new URL(facts[key]).hostname;
    if (!facts.domains.includes(host)) {
      errors.push(`sender-facts.json ${key} is on ${host}, which is not in domains.`);
    }
  }
  return errors;
}

/**
 * Check a desk folder: its manifest names the facts file, the facts pass, the desk URL
 * ends in the manifest's network name, and the domain proof names the same desk.
 *
 * :param folder: The desk folder, which holds agent-manifest.json.
 * :param files: The parsed {manifest, facts, proof}, to check them without reading the
 *   folder; read from the folder when left out.
 * :return: The error messages; empty when the desk passes.
 */
export async function validateDesk(folder, files = null) {
  const read = async (name) => JSON.parse(await readFile(path.join(folder, name), "utf8"));
  const manifest = files ? files.manifest : await read("agent-manifest.json");
  const pointer = manifest.sender_facts;
  if (typeof pointer !== "string" || !pointer.startsWith("./")) {
    return ["agent-manifest.json needs \"sender_facts\": \"./sender-facts.json\" (a path next to the manifest)."];
  }
  const facts = files ? files.facts : await read(pointer);
  const errors = validateFacts(facts);
  if (errors.length) {
    return errors;
  }
  const network = manifest.networks?.[0]?.name;
  if (new URL(facts.desk).pathname.split("/").at(-1) !== network) {
    errors.push(`sender-facts.json desk must end in the manifest's network name "${network}".`);
  }
  const proof = files ? files.proof : await read(".well-known/sender-desk.json");
  if (proof?.version !== 1 || proof?.desk !== facts.desk || Object.keys(proof).length !== 2) {
    errors.push(`.well-known/sender-desk.json must be {"version": 1, "desk": "${facts.desk}"}.`);
  }
  return errors;
}

// Run as a script: check each folder given and print the result.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const folders = process.argv.slice(2);
  if (!folders.length) {
    console.error("Usage: node validate.mjs <desk folder> [<desk folder> ...]");
    process.exit(2);
  }
  let failed = false;
  for (const folder of folders) {
    const errors = await validateDesk(folder).catch((error) => [error.message]);
    console.log(errors.length ? `${folder}: FAILED\n  ${errors.join("\n  ")}` : `${folder}: OK`);
    failed ||= errors.length > 0;
  }
  process.exit(failed ? 1 : 0);
}
