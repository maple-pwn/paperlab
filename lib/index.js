// src/index.ts
import { randomUUID } from "crypto";
import { access, appendFile, mkdir, readFile, readdir, realpath, writeFile } from "fs/promises";
import { homedir } from "os";
import path2 from "path";

// node_modules/.pnpm/@deepseek-ai+cosmokit@1.8.2/node_modules/@deepseek-ai/cosmokit/lib/index.js
function isNullable(value) {
  return value === null || value === void 0;
}
function isPlainObject(data) {
  return data && typeof data === "object" && !Array.isArray(data);
}
function filterKeys(object, filter) {
  return Object.fromEntries(Object.entries(object).filter(([key, value]) => filter(key, value)));
}
function mapValues(object, transform) {
  return Object.fromEntries(Object.entries(object).map(([key, value]) => [key, transform(value, key)]));
}
function pick(source, keys, forced) {
  if (!keys) return { ...source };
  const result = {};
  for (const key of keys) if (forced || source[key] !== void 0) result[key] = source[key];
  return result;
}
function is(type, value) {
  if (arguments.length === 1) return (value2) => is(type, value2);
  return type in globalThis && value instanceof globalThis[type] || Object.prototype.toString.call(value).slice(8, -1) === type;
}
function isArrayBufferLike(value) {
  return is("ArrayBuffer", value) || is("SharedArrayBuffer", value);
}
function isArrayBufferSource(value) {
  return isArrayBufferLike(value) || ArrayBuffer.isView(value);
}
var Binary;
(function(Binary2) {
  Binary2.is = isArrayBufferLike;
  Binary2.isSource = isArrayBufferSource;
  function fromSource(source) {
    if (ArrayBuffer.isView(source)) return source.buffer.slice(source.byteOffset, source.byteOffset + source.byteLength);
    else return source;
  }
  Binary2.fromSource = fromSource;
  function toBase64(source) {
    source = fromSource(source);
    if (typeof Buffer !== "undefined") return Buffer.from(source).toString("base64");
    let binary = "";
    const bytes = new Uint8Array(source);
    for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
  }
  Binary2.toBase64 = toBase64;
  function fromBase64(source) {
    if (typeof Buffer !== "undefined") return fromSource(Buffer.from(source, "base64"));
    return Uint8Array.from(atob(source), (c) => c.charCodeAt(0));
  }
  Binary2.fromBase64 = fromBase64;
  function toHex(source) {
    source = fromSource(source);
    if (typeof Buffer !== "undefined") return Buffer.from(source).toString("hex");
    return Array.from(new Uint8Array(source), (byte) => byte.toString(16).padStart(2, "0")).join("");
  }
  Binary2.toHex = toHex;
  function fromHex(source) {
    if (typeof Buffer !== "undefined") return fromSource(Buffer.from(source, "hex"));
    const hex = source.length % 2 === 0 ? source : source.slice(0, source.length - 1);
    const buffer = [];
    for (let i = 0; i < hex.length; i += 2) buffer.push(parseInt(`${hex[i]}${hex[i + 1]}`, 16));
    return Uint8Array.from(buffer).buffer;
  }
  Binary2.fromHex = fromHex;
})(Binary || (Binary = {}));
var base64ToArrayBuffer = Binary.fromBase64;
var arrayBufferToBase64 = Binary.toBase64;
var hexToArrayBuffer = Binary.fromHex;
var arrayBufferToHex = Binary.toHex;
function clone(source, refs = /* @__PURE__ */ new Map()) {
  if (!source || typeof source !== "object") return source;
  if (is("Date", source)) return new Date(source.valueOf());
  if (is("RegExp", source)) return new RegExp(source.source, source.flags);
  if (isArrayBufferLike(source)) return source.slice(0);
  if (ArrayBuffer.isView(source)) return source.buffer.slice(source.byteOffset, source.byteOffset + source.byteLength);
  const cached = refs.get(source);
  if (cached) return cached;
  if (Array.isArray(source)) {
    const result2 = [];
    refs.set(source, result2);
    source.forEach((value, index) => {
      result2[index] = Reflect.apply(clone, null, [value, refs]);
    });
    return result2;
  }
  const result = Object.create(Object.getPrototypeOf(source));
  refs.set(source, result);
  for (const key of Reflect.ownKeys(source)) {
    const descriptor = { ...Reflect.getOwnPropertyDescriptor(source, key) };
    if ("value" in descriptor) descriptor.value = Reflect.apply(clone, null, [descriptor.value, refs]);
    Reflect.defineProperty(result, key, descriptor);
  }
  return result;
}
function deepEqual(a, b, strict) {
  if (a === b) return true;
  if (!strict && isNullable(a) && isNullable(b)) return true;
  if (typeof a !== typeof b) return false;
  if (typeof a !== "object") return false;
  if (!a || !b) return false;
  function check(test, then) {
    return test(a) ? test(b) ? then(a, b) : false : test(b) ? false : void 0;
  }
  return check(Array.isArray, (a2, b2) => a2.length === b2.length && a2.every((item, index) => deepEqual(item, b2[index]))) ?? check(is("Date"), (a2, b2) => a2.valueOf() === b2.valueOf()) ?? check(is("RegExp"), (a2, b2) => a2.source === b2.source && a2.flags === b2.flags) ?? check(isArrayBufferLike, (a2, b2) => {
    if (a2.byteLength !== b2.byteLength) return false;
    const viewA = new Uint8Array(a2);
    const viewB = new Uint8Array(b2);
    for (let i = 0; i < viewA.length; i++) if (viewA[i] !== viewB[i]) return false;
    return true;
  }) ?? Object.keys({
    ...a,
    ...b
  }).every((key) => deepEqual(a[key], b[key], strict));
}
var Time;
(function(Time2) {
  Time2.millisecond = 1;
  Time2.second = 1e3;
  Time2.minute = Time2.second * 60;
  Time2.hour = Time2.minute * 60;
  Time2.day = Time2.hour * 24;
  Time2.week = Time2.day * 7;
  let timezoneOffset = (/* @__PURE__ */ new Date()).getTimezoneOffset();
  function setTimezoneOffset(offset) {
    timezoneOffset = offset;
  }
  Time2.setTimezoneOffset = setTimezoneOffset;
  function getTimezoneOffset() {
    return timezoneOffset;
  }
  Time2.getTimezoneOffset = getTimezoneOffset;
  function getDateNumber(date2 = /* @__PURE__ */ new Date(), offset) {
    if (typeof date2 === "number") date2 = new Date(date2);
    if (offset === void 0) offset = timezoneOffset;
    return Math.floor((date2.valueOf() / Time2.minute - offset) / 1440);
  }
  Time2.getDateNumber = getDateNumber;
  function fromDateNumber(value, offset) {
    const date2 = new Date(value * Time2.day);
    if (offset === void 0) offset = timezoneOffset;
    return new Date(+date2 + offset * Time2.minute);
  }
  Time2.fromDateNumber = fromDateNumber;
  const numeric = /\d+(?:\.\d+)?/.source;
  const timeRegExp = new RegExp(`^${[
    "w(?:eek(?:s)?)?",
    "d(?:ay(?:s)?)?",
    "h(?:our(?:s)?)?",
    "m(?:in(?:ute)?(?:s)?)?",
    "s(?:ec(?:ond)?(?:s)?)?"
  ].map((unit) => `(${numeric}${unit})?`).join("")}$`);
  function parseTime(source) {
    const capture = timeRegExp.exec(source);
    if (!capture) return 0;
    return (parseFloat(capture[1]) * Time2.week || 0) + (parseFloat(capture[2]) * Time2.day || 0) + (parseFloat(capture[3]) * Time2.hour || 0) + (parseFloat(capture[4]) * Time2.minute || 0) + (parseFloat(capture[5]) * Time2.second || 0);
  }
  Time2.parseTime = parseTime;
  function parseDate(date2) {
    const parsed = parseTime(date2);
    if (parsed) date2 = Date.now() + parsed;
    else if (/^\d{1,2}(:\d{1,2}){1,2}$/.test(date2)) date2 = `${(/* @__PURE__ */ new Date()).toLocaleDateString()}-${date2}`;
    else if (/^\d{1,2}-\d{1,2}-\d{1,2}(:\d{1,2}){1,2}$/.test(date2)) date2 = `${(/* @__PURE__ */ new Date()).getFullYear()}-${date2}`;
    return date2 ? new Date(date2) : /* @__PURE__ */ new Date();
  }
  Time2.parseDate = parseDate;
  function format(ms) {
    const abs = Math.abs(ms);
    if (abs >= Time2.day - Time2.hour / 2) return Math.round(ms / Time2.day) + "d";
    else if (abs >= Time2.hour - Time2.minute / 2) return Math.round(ms / Time2.hour) + "h";
    else if (abs >= Time2.minute - Time2.second / 2) return Math.round(ms / Time2.minute) + "m";
    else if (abs >= Time2.second) return Math.round(ms / Time2.second) + "s";
    return ms + "ms";
  }
  Time2.format = format;
  function toDigits(source, length = 2) {
    return source.toString().padStart(length, "0");
  }
  Time2.toDigits = toDigits;
  function template(template2, time = /* @__PURE__ */ new Date()) {
    return template2.replace("yyyy", time.getFullYear().toString()).replace("yy", time.getFullYear().toString().slice(2)).replace("MM", toDigits(time.getMonth() + 1)).replace("dd", toDigits(time.getDate())).replace("hh", toDigits(time.getHours())).replace("mm", toDigits(time.getMinutes())).replace("ss", toDigits(time.getSeconds())).replace("SSS", toDigits(time.getMilliseconds(), 3));
  }
  Time2.template = template;
})(Time || (Time = {}));

// node_modules/.pnpm/@deepseek-ai+schemastery@3.18.1/node_modules/@deepseek-ai/schemastery/lib/index.mjs
var kSchema = /* @__PURE__ */ Symbol.for("schemastery");
var kValidationError = /* @__PURE__ */ Symbol.for("ValidationError");
globalThis.__schemastery_index__ ??= 0;
globalThis.__schemastery_refs__ = void 0;
var ValidationError = class extends TypeError {
  options;
  name = "ValidationError";
  constructor(message, options) {
    let prefix = "$";
    for (const segment of options.path || []) if (typeof segment === "string") prefix += "." + segment;
    else if (typeof segment === "number") prefix += "[" + segment + "]";
    else if (typeof segment === "symbol") prefix += `[Symbol(${segment.toString()})]`;
    if (prefix.startsWith(".")) prefix = prefix.slice(1);
    super((prefix === "$" ? "" : `${prefix} `) + message);
    this.options = options;
  }
  static is(error) {
    return !!error?.[kValidationError];
  }
};
Object.defineProperty(ValidationError.prototype, kValidationError, { value: true });
var Schema = function(options) {
  const schema = function(data, options2 = {}) {
    return Schema.resolve(data, schema, options2)[0];
  };
  if (options.refs) {
    const refs = mapValues(options.refs, (options2) => new Schema(options2));
    const getRef = (uid) => refs[uid];
    for (const key in refs) {
      const options2 = refs[key];
      options2.sKey = getRef(options2.sKey);
      options2.inner = getRef(options2.inner);
      options2.list = options2.list && options2.list.map(getRef);
      options2.dict = options2.dict && mapValues(options2.dict, getRef);
    }
    return refs[options.uid];
  }
  Object.assign(schema, options);
  if (typeof schema.callback === "string") try {
    schema.callback = new Function("return " + schema.callback)();
  } catch {
  }
  Object.defineProperty(schema, "uid", { value: globalThis.__schemastery_index__++ });
  Object.setPrototypeOf(schema, Schema.prototype);
  schema.meta ||= {};
  schema.toString = schema.toString.bind(schema);
  return schema;
};
Schema.prototype = Object.create(Function.prototype);
Schema.prototype[kSchema] = true;
Object.defineProperty(Schema.prototype, "~standard", { get() {
  return {
    version: 1,
    vendor: "schemastery",
    validate: (value) => {
      try {
        return { value: Schema.resolve(value, this, {})[0] };
      } catch (error) {
        if (ValidationError.is(error)) return { issues: [{
          message: error.message,
          path: error.options.path
        }] };
        throw error;
      }
    }
  };
} });
Schema.ValidationError = ValidationError;
Schema.prototype.toJSON = function toJSON() {
  if (globalThis.__schemastery_refs__) {
    globalThis.__schemastery_refs__[this.uid] ??= JSON.parse(JSON.stringify({ ...this }));
    return this.uid;
  }
  globalThis.__schemastery_refs__ = { [this.uid]: { ...this } };
  globalThis.__schemastery_refs__[this.uid] = JSON.parse(JSON.stringify({ ...this }));
  const result = {
    uid: this.uid,
    refs: globalThis.__schemastery_refs__
  };
  globalThis.__schemastery_refs__ = void 0;
  return result;
};
Schema.prototype.set = function set(key, value) {
  this.dict[key] = value;
  return this;
};
Schema.prototype.push = function push(value) {
  this.list.push(value);
  return this;
};
function mergeDesc(original, messages) {
  const result = typeof original === "string" ? { "": original } : { ...original };
  for (const locale in messages) {
    const value = messages[locale];
    if (value?.$description || value?.$desc) result[locale] = value.$description || value.$desc;
    else if (typeof value === "string") result[locale] = value;
  }
  return result;
}
function getInner(value) {
  return value?.$value ?? value?.$inner;
}
function extractKeys(data) {
  return filterKeys(data ?? {}, (key) => !key.startsWith("$"));
}
Schema.prototype.i18n = function i18n(messages) {
  const schema = Schema(this);
  const desc = mergeDesc(schema.meta.description, messages);
  if (Object.keys(desc).length) schema.meta.description = desc;
  if (schema.dict) schema.dict = mapValues(schema.dict, (inner, key) => {
    return inner.i18n(mapValues(messages, (data) => getInner(data)?.[key] ?? data?.[key]));
  });
  if (schema.list) schema.list = schema.list.map((inner, index) => {
    return inner.i18n(mapValues(messages, (data = {}) => {
      if (Array.isArray(getInner(data))) return getInner(data)[index];
      if (Array.isArray(data)) return data[index];
      return extractKeys(data);
    }));
  });
  if (schema.inner) schema.inner = schema.inner.i18n(mapValues(messages, (data) => {
    if (getInner(data)) return getInner(data);
    return extractKeys(data);
  }));
  if (schema.sKey) schema.sKey = schema.sKey.i18n(mapValues(messages, (data) => data?.$key));
  return schema;
};
Schema.prototype.extra = function extra(key, value) {
  const schema = Schema(this);
  schema.meta = {
    ...schema.meta,
    [key]: value
  };
  return schema;
};
for (const key of [
  "required",
  "disabled",
  "collapse",
  "hidden",
  "loose"
]) Object.assign(Schema.prototype, { [key](value = true) {
  const schema = Schema(this);
  schema.meta = {
    ...schema.meta,
    [key]: value
  };
  return schema;
} });
Schema.prototype.deprecated = function deprecated() {
  const schema = Schema(this);
  schema.meta.badges ||= [];
  schema.meta.badges.push({
    text: "deprecated",
    type: "danger"
  });
  return schema;
};
Schema.prototype.experimental = function experimental() {
  const schema = Schema(this);
  schema.meta.badges ||= [];
  schema.meta.badges.push({
    text: "experimental",
    type: "warning"
  });
  return schema;
};
Schema.prototype.pattern = function pattern(regexp) {
  const schema = Schema(this);
  const pattern2 = pick(regexp, ["source", "flags"]);
  schema.meta = {
    ...schema.meta,
    pattern: pattern2
  };
  return schema;
};
Schema.prototype.simplify = function simplify(value) {
  if (deepEqual(value, this.meta.default, this.type === "dict")) return null;
  if (isNullable(value)) return value;
  if (this.type === "object" || this.type === "dict") {
    const result = {};
    for (const key in value) {
      const item = (this.type === "object" ? this.dict[key] : this.inner)?.simplify(value[key]);
      if (this.type === "dict" || !isNullable(item)) result[key] = item;
    }
    if (deepEqual(result, this.meta.default, this.type === "dict")) return null;
    return result;
  } else if (this.type === "array" || this.type === "tuple") {
    const result = [];
    value.forEach((value2, index) => {
      const schema = this.type === "array" ? this.inner : this.list[index];
      const item = schema ? schema.simplify(value2) : value2;
      result.push(item);
    });
    return result;
  } else if (this.type === "intersect") {
    const result = {};
    for (const item of this.list) Object.assign(result, item.simplify(value));
    return result;
  } else if (this.type === "union") for (const schema of this.list) try {
    Schema.resolve(value, schema, {});
    return schema.simplify(value);
  } catch {
  }
  return value;
};
Schema.prototype.toString = function toString(inline) {
  return formatters[this.type]?.(this, inline) ?? `Schema<${this.type}>`;
};
Schema.prototype.role = function role(role, extra2) {
  const schema = Schema(this);
  schema.meta = {
    ...schema.meta,
    role,
    extra: extra2
  };
  return schema;
};
for (const key of [
  "default",
  "link",
  "comment",
  "description",
  "max",
  "min",
  "step"
]) Object.assign(Schema.prototype, { [key](value) {
  const schema = Schema(this);
  schema.meta = {
    ...schema.meta,
    [key]: value
  };
  return schema;
} });
var resolvers = {};
Schema.extend = function extend(type, resolve2) {
  resolvers[type] = resolve2;
};
Schema.resolve = function resolve(data, schema, options = {}, strict = false) {
  if (!schema) return [data];
  if (options.ignore?.(data, schema)) return [data];
  if (isNullable(data) && schema.type !== "lazy") {
    if (schema.meta.required) throw new ValidationError(`missing required value`, options);
    let current = schema;
    let fallback = schema.meta.default;
    while (current?.type === "intersect" && isNullable(fallback)) {
      current = current.list[0];
      fallback = current?.meta.default;
    }
    if (isNullable(fallback)) return [data];
    data = clone(fallback);
  }
  const callback = resolvers[schema.type];
  if (!callback) throw new ValidationError(`unsupported type "${schema.type}"`, options);
  try {
    return callback(data, schema, options, strict);
  } catch (error) {
    if (!schema.meta.loose) throw error;
    return [schema.meta.default];
  }
};
Schema.from = function from(source) {
  if (isNullable(source)) return Schema.any();
  else if ([
    "string",
    "number",
    "boolean"
  ].includes(typeof source)) return Schema.const(source).required();
  else if (source[kSchema]) return source;
  else if (typeof source === "function") switch (source) {
    case String:
      return Schema.string().required();
    case Number:
      return Schema.number().required();
    case Boolean:
      return Schema.boolean().required();
    case Function:
      return Schema.function().required();
    default:
      return Schema.is(source).required();
  }
  else throw new TypeError(`cannot infer schema from ${source}`);
};
Schema.lazy = function lazy(builder) {
  const toJSON2 = () => {
    if (!schema.inner[kSchema]) {
      schema.inner = schema.builder();
      schema.inner.meta = {
        ...schema.meta,
        ...schema.inner.meta
      };
    }
    return schema.inner.toJSON();
  };
  const schema = new Schema({
    type: "lazy",
    builder,
    inner: { toJSON: toJSON2 }
  });
  return schema;
};
Schema.natural = function natural() {
  return Schema.number().step(1).min(0);
};
Schema.percent = function percent() {
  return Schema.number().step(0.01).min(0).max(1).role("slider");
};
Schema.date = function date() {
  return Schema.union([Schema.is(Date), Schema.transform(Schema.string().role("datetime"), (value, options) => {
    const date2 = new Date(value);
    if (isNaN(+date2)) throw new ValidationError(`invalid date "${value}"`, options);
    return date2;
  }, true)]);
};
Schema.regExp = function regExp(flag = "") {
  return Schema.union([Schema.is(RegExp), Schema.transform(Schema.string().role("regexp", { flag }), (value, options) => {
    try {
      return new RegExp(value, flag);
    } catch (e) {
      throw new ValidationError(e.message, options);
    }
  }, true)]);
};
Schema.arrayBuffer = function arrayBuffer(encoding) {
  return Schema.union([
    Schema.is(ArrayBuffer),
    Schema.is(SharedArrayBuffer),
    Schema.transform(Schema.any(), (value, options) => {
      if (Binary.isSource(value)) return Binary.fromSource(value);
      throw new ValidationError(`expected ArrayBufferSource but got ${value}`, options);
    }, true),
    ...encoding ? [Schema.transform(Schema.string(), (value, options) => {
      try {
        return encoding === "base64" ? Binary.fromBase64(value) : Binary.fromHex(value);
      } catch (e) {
        throw new ValidationError(e.message, options);
      }
    }, true)] : []
  ]);
};
Schema.extend("lazy", (data, schema, options, strict) => {
  if (!schema.inner[kSchema]) {
    schema.inner = schema.builder();
    schema.inner.meta = {
      ...schema.meta,
      ...schema.inner.meta
    };
  }
  return Schema.resolve(data, schema.inner, options, strict);
});
Schema.extend("any", (data) => {
  return [data];
});
Schema.extend("never", (data, _, options) => {
  throw new ValidationError(`expected nullable but got ${data}`, options);
});
Schema.extend("const", (data, { value }, options) => {
  if (deepEqual(data, value)) return [value];
  throw new ValidationError(`expected ${value} but got ${data}`, options);
});
function checkWithinRange(data, meta, description, options, skipMin = false) {
  const { max = Infinity, min = -Infinity } = meta;
  if (data > max) throw new ValidationError(`expected ${description} <= ${max} but got ${data}`, options);
  if (data < min && !skipMin) throw new ValidationError(`expected ${description} >= ${min} but got ${data}`, options);
}
Schema.extend("string", (data, { meta }, options) => {
  if (typeof data !== "string") throw new ValidationError(`expected string but got ${data}`, options);
  if (meta.pattern) {
    const regexp = new RegExp(meta.pattern.source, meta.pattern.flags);
    if (!regexp.test(data)) throw new ValidationError(`expect string to match regexp ${regexp}`, options);
  }
  checkWithinRange(data.length, meta, "string length", options);
  return [data];
});
function decimalShift(data, digits) {
  const str = data.toString();
  if (str.includes("e")) return data * Math.pow(10, digits);
  const index = str.indexOf(".");
  if (index === -1) return data * Math.pow(10, digits);
  const frac = str.slice(index + 1);
  const integer = str.slice(0, index);
  if (frac.length <= digits) return +(integer + frac.padEnd(digits, "0"));
  return +(integer + frac.slice(0, digits) + "." + frac.slice(digits));
}
function isMultipleOf(data, min, step) {
  step = Math.abs(step);
  if (!/^\d+\.\d+$/.test(step.toString())) return (data - min) % step === 0;
  const index = step.toString().indexOf(".");
  const digits = step.toString().slice(index + 1).length;
  return Math.abs(decimalShift(data, digits) - decimalShift(min, digits)) % decimalShift(step, digits) === 0;
}
Schema.extend("number", (data, { meta }, options) => {
  if (typeof data !== "number") throw new ValidationError(`expected number but got ${data}`, options);
  checkWithinRange(data, meta, "number", options);
  const { step } = meta;
  if (step && !isMultipleOf(data, meta.min ?? 0, step)) throw new ValidationError(`expected number multiple of ${step} but got ${data}`, options);
  return [data];
});
Schema.extend("boolean", (data, _, options) => {
  if (typeof data === "boolean") return [data];
  throw new ValidationError(`expected boolean but got ${data}`, options);
});
Schema.extend("bitset", (data, { bits, meta }, options) => {
  let value = 0, keys = [];
  if (typeof data === "number") {
    value = data;
    for (const key in bits) if (data & bits[key]) keys.push(key);
  } else if (Array.isArray(data)) {
    keys = data;
    for (const key of keys) {
      if (typeof key !== "string") throw new ValidationError(`expected string but got ${key}`, options);
      if (key in bits) value |= bits[key];
    }
  } else throw new ValidationError(`expected number or array but got ${data}`, options);
  if (value === meta.default) return [value];
  return [value, keys];
});
Schema.extend("function", (data, _, options) => {
  if (typeof data === "function") return [data];
  throw new ValidationError(`expected function but got ${data}`, options);
});
Schema.extend("is", (data, { constructor }, options) => {
  if (typeof constructor === "function") {
    if (data instanceof constructor) return [data];
    throw new ValidationError(`expected ${constructor.name} but got ${data}`, options);
  } else {
    if (isNullable(data)) throw new ValidationError(`expected ${constructor} but got ${data}`, options);
    let prototype = Object.getPrototypeOf(data);
    while (prototype) {
      if (prototype.constructor?.name === constructor) return [data];
      prototype = Object.getPrototypeOf(prototype);
    }
    throw new ValidationError(`expected ${constructor} but got ${data}`, options);
  }
});
function property(data, key, schema, options) {
  try {
    const [value, adapted] = Schema.resolve(data[key], schema, {
      ...options,
      path: [...options.path || [], key]
    });
    if (adapted !== void 0) data[key] = adapted;
    return value;
  } catch (e) {
    if (!options?.autofix) throw e;
    delete data[key];
    return schema.meta.default;
  }
}
Schema.extend("array", (data, { inner, meta }, options) => {
  if (!Array.isArray(data)) throw new ValidationError(`expected array but got ${data}`, options);
  checkWithinRange(data.length, meta, "array length", options, !isNullable(inner.meta.default));
  return [data.map((_, index) => property(data, index, inner, options))];
});
Schema.extend("dict", (data, { inner, sKey }, options, strict) => {
  if (!isPlainObject(data)) throw new ValidationError(`expected object but got ${data}`, options);
  const result = {};
  for (const key in data) {
    let rKey;
    try {
      rKey = Schema.resolve(key, sKey, options)[0];
    } catch (error) {
      if (strict) continue;
      throw error;
    }
    result[rKey] = property(data, key, inner, options);
    data[rKey] = data[key];
    if (key !== rKey) delete data[key];
  }
  return [result];
});
Schema.extend("tuple", (data, { list }, options, strict) => {
  if (!Array.isArray(data)) throw new ValidationError(`expected array but got ${data}`, options);
  const result = list.map((inner, index) => property(data, index, inner, options));
  if (strict) return [result];
  result.push(...data.slice(list.length));
  return [result];
});
function merge(result, data) {
  for (const key in data) {
    if (key in result) continue;
    result[key] = data[key];
  }
}
Schema.extend("object", (data, { dict }, options, strict) => {
  if (!isPlainObject(data)) throw new ValidationError(`expected object but got ${data}`, options);
  const result = {};
  for (const key in dict) {
    const value = property(data, key, dict[key], options);
    if (!isNullable(value) || key in data) result[key] = value;
  }
  if (!strict) merge(result, data);
  return [result];
});
Schema.extend("union", (data, { list, toString: toString2 }, options, strict) => {
  const messages = [];
  for (const inner of list) try {
    return Schema.resolve(data, inner, options, strict);
  } catch (error) {
    messages.push(error);
  }
  throw new ValidationError(`expected ${toString2()} but got ${JSON.stringify(data)}`, options);
});
Schema.extend("intersect", (data, { list, toString: toString2 }, options, strict) => {
  if (!list.length) return [data];
  let result;
  for (const inner of list) {
    const value = Schema.resolve(data, inner, options, true)[0];
    if (isNullable(value)) continue;
    if (isNullable(result)) result = value;
    else if (typeof result !== typeof value) throw new ValidationError(`expected ${toString2()} but got ${JSON.stringify(data)}`, options);
    else if (typeof value === "object") merge(result ??= {}, value);
    else if (result !== value) throw new ValidationError(`expected ${toString2()} but got ${JSON.stringify(data)}`, options);
  }
  if (!strict && isPlainObject(data)) merge(result, data);
  return [result];
});
Schema.extend("transform", (data, { inner, callback, preserve }, options) => {
  const [result, adapted = data] = Schema.resolve(data, inner, options, true);
  if (preserve) return [callback(result)];
  else return [callback(result), callback(adapted)];
});
var formatters = {};
function defineMethod(name2, keys, format) {
  formatters[name2] = format;
  Object.assign(Schema, { [name2](...args) {
    const schema = new Schema({ type: name2 });
    keys.forEach((key, index) => {
      switch (key) {
        case "sKey":
          schema.sKey = args[index] ?? Schema.string();
          break;
        case "inner":
          schema.inner = Schema.from(args[index]);
          break;
        case "list":
          schema.list = args[index].map(Schema.from);
          break;
        case "dict":
          schema.dict = mapValues(args[index], Schema.from);
          break;
        case "bits":
          schema.bits = {};
          for (const key2 in args[index]) {
            if (typeof args[index][key2] !== "number") continue;
            schema.bits[key2] = args[index][key2];
          }
          break;
        case "callback": {
          const callback = schema.callback = args[index];
          callback["toJSON"] ||= () => callback.toString();
          break;
        }
        case "constructor": {
          const constructor = schema.constructor = args[index];
          if (typeof constructor === "function") constructor["toJSON"] ||= () => constructor["name"];
          break;
        }
        default:
          schema[key] = args[index];
      }
    });
    if (name2 === "object" || name2 === "dict") schema.meta.default = {};
    else if (name2 === "array" || name2 === "tuple") schema.meta.default = [];
    else if (name2 === "bitset") schema.meta.default = 0;
    return schema;
  } });
}
defineMethod("is", ["constructor"], ({ constructor }) => {
  if (typeof constructor === "function") return constructor.name;
  else return constructor;
});
defineMethod("any", [], () => "any");
defineMethod("never", [], () => "never");
defineMethod("const", ["value"], ({ value }) => typeof value === "string" ? JSON.stringify(value) : value);
defineMethod("string", [], () => "string");
defineMethod("number", [], () => "number");
defineMethod("boolean", [], () => "boolean");
defineMethod("bitset", ["bits"], () => "bitset");
defineMethod("function", [], () => "function");
defineMethod("array", ["inner"], ({ inner }) => `${inner.toString(true)}[]`);
defineMethod("dict", ["inner", "sKey"], ({ inner, sKey }) => `{ [key: ${sKey.toString()}]: ${inner.toString()} }`);
defineMethod("tuple", ["list"], ({ list }) => `[${list.map((inner) => inner.toString()).join(", ")}]`);
defineMethod("object", ["dict"], ({ dict }) => {
  if (Object.keys(dict).length === 0) return "{}";
  return `{ ${Object.entries(dict).map(([key, inner]) => {
    return `${key}${inner.meta.required ? "" : "?"}: ${inner.toString()}`;
  }).join(", ")} }`;
});
defineMethod("union", ["list"], ({ list }, inline) => {
  const result = list.map(({ toString: format }) => format()).join(" | ");
  return inline ? `(${result})` : result;
});
defineMethod("intersect", ["list"], ({ list }) => {
  return `${list.map((inner) => inner.toString(true)).join(" & ")}`;
});
defineMethod("transform", [
  "inner",
  "callback",
  "preserve"
], ({ inner }, isInner) => inner.toString(isInner));

// src/index.ts
import { installModelSelection } from "@deepseek-ai/dsh-agent";
import { createUserMessage, ReasoningEffortId } from "@deepseek-ai/dsh-llm";
import { SessionId } from "@deepseek-ai/dsh-session";

// src/backend.ts
import { execFile } from "child_process";
import { promises as fs } from "fs";
import path from "path";
import { promisify } from "util";
var execFileAsync = promisify(execFile);
var ALLOWED_SUFFIX = /* @__PURE__ */ new Set([".tex", ".bib", ".sty", ".cls", ".bst", ".bbl", ".ltx"]);
var SKIP_DIRS = /* @__PURE__ */ new Set([".git", ".paperlab", "node_modules", "dist", "build"]);
var MAX_FILE_BYTES = 4e5;
var MAX_TOTAL_BYTES = 15e5;
var ProjectError = class extends Error {
};
async function validateProjectDir(input) {
  const abs = path.resolve(input);
  let stat;
  try {
    stat = await fs.stat(abs);
  } catch {
    throw new ProjectError(`\u9879\u76EE\u76EE\u5F55\u4E0D\u5B58\u5728\uFF1A${abs}`);
  }
  if (!stat.isDirectory()) {
    throw new ProjectError(`\u4E0D\u662F\u76EE\u5F55\uFF1A${abs}`);
  }
  return abs;
}
async function walkTexFiles(dir, rel, out) {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.name.startsWith(".") || SKIP_DIRS.has(entry.name)) continue;
    const abs = path.join(dir, entry.name);
    const nextRel = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      await walkTexFiles(abs, nextRel, out);
    } else if (ALLOWED_SUFFIX.has(path.extname(entry.name).toLowerCase())) {
      out.push(nextRel);
    }
  }
}
async function detectMainTex(projectDir) {
  const texes = [];
  await walkTexFiles(projectDir, "", texes);
  for (const rel of texes) {
    try {
      const text = await fs.readFile(path.join(projectDir, rel), "utf8");
      if (text.slice(0, 2e4).includes("\\documentclass")) return rel;
    } catch {
    }
  }
  return texes[0] ?? "main.tex";
}
async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, "utf8"));
  } catch {
    return fallback;
  }
}
async function writeJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(value, null, 2), "utf8");
}
async function readProjectState(inputDir) {
  const projectDir = await validateProjectDir(inputDir);
  const mainTex = await detectMainTex(projectDir);
  const rels = [];
  await walkTexFiles(projectDir, "", rels);
  rels.sort();
  const files = [];
  let total = 0;
  for (const rel of rels) {
    try {
      const full = path.join(projectDir, rel);
      const stat = await fs.stat(full);
      const bytes = Math.min(stat.size, MAX_FILE_BYTES);
      if (total + bytes > MAX_TOTAL_BYTES) break;
      const content = await fs.readFile(full, "utf8");
      files.push({ path: rel, content: content.slice(0, MAX_FILE_BYTES) });
      total += bytes;
    } catch {
    }
  }
  const annotations = await readJson(
    path.join(projectDir, "annotations.json"),
    []
  );
  const meta = await readJson(
    path.join(projectDir, "paperlab.json"),
    {}
  );
  return {
    projectDir,
    mainTex,
    files,
    annotations: annotations.filter((a) => a && typeof a === "object"),
    compileOk: Boolean(meta.compileOk)
  };
}
function assertInside(projectDir, rel) {
  if (!rel || rel.includes("\0")) throw new ProjectError("\u975E\u6CD5\u6587\u4EF6\u8DEF\u5F84");
  const abs = path.resolve(projectDir, rel);
  if (abs !== projectDir && !abs.startsWith(projectDir + path.sep)) {
    throw new ProjectError(`\u8DEF\u5F84\u8D8A\u754C\uFF1A${rel}`);
  }
  if (path.basename(abs).startsWith(".") || rel.split("/").some((p) => p === ".git" || p === ".paperlab")) {
    throw new ProjectError(`\u7981\u6B62\u4FEE\u6539\u5DE5\u4F5C\u533A\u6587\u4EF6\uFF1A${rel}`);
  }
  if (!ALLOWED_SUFFIX.has(path.extname(abs).toLowerCase())) {
    throw new ProjectError(`\u4EC5\u5141\u8BB8\u4FEE\u6539\u8BBA\u6587\u6E90\u6587\u4EF6\uFF08.tex/.bib/.sty/.cls/.bst/.bbl\uFF09\uFF1A${rel}`);
  }
  return abs;
}
async function applyEdits(inputDir, edits) {
  const projectDir = await validateProjectDir(inputDir);
  const outcomes = [];
  let appliedCount = 0;
  for (const edit of edits) {
    try {
      if (!edit.find) throw new ProjectError("find \u4E0D\u80FD\u4E3A\u7A7A");
      const abs = assertInside(projectDir, edit.path);
      const content = await fs.readFile(abs, "utf8");
      const first = content.indexOf(edit.find);
      if (first < 0) throw new ProjectError("\u627E\u4E0D\u5230\u76EE\u6807\u6587\u672C\uFF0C\u8BF7\u7528\u6587\u4EF6\u4E2D\u7684\u539F\u6587");
      const second = content.indexOf(edit.find, first + edit.find.length);
      if (second >= 0) {
        throw new ProjectError("\u76EE\u6807\u6587\u672C\u4E0D\u552F\u4E00\uFF0C\u8BF7\u52A0\u957F find \u4EE5\u63D0\u4F9B\u66F4\u591A\u4E0A\u4E0B\u6587");
      }
      const next = content.slice(0, first) + edit.replace + content.slice(first + edit.find.length);
      await fs.writeFile(abs, next, "utf8");
      appliedCount += 1;
      outcomes.push({ path: edit.path, ok: true, message: "\u5DF2\u5E94\u7528" });
    } catch (err) {
      outcomes.push({
        path: edit.path,
        ok: false,
        message: err instanceof Error ? err.message : String(err)
      });
    }
  }
  return { appliedCount, outcomes };
}
function splitCommand(command) {
  const parts = [];
  let current = "";
  let quote = "";
  for (const ch of command) {
    if (quote) {
      if (ch === quote) quote = "";
      else current += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === " " || ch === "	" || ch === "\n") {
      if (current) {
        parts.push(current);
        current = "";
      }
    } else {
      current += ch;
    }
  }
  if (current) parts.push(current);
  return parts;
}
var XETEX_MARKERS = ["xeCJK", "fontspec", "\\XeTeX", "\\setCJKmainfont"];
async function fileExists(file) {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}
async function needsXetex(projectDir) {
  let entries = [];
  try {
    entries = await fs.readdir(projectDir);
  } catch {
    return false;
  }
  for (const name2 of entries.slice(0, 40)) {
    const ext = path.extname(name2).toLowerCase();
    if (ext !== ".tex" && ext !== ".cls" && ext !== ".sty") continue;
    try {
      const head = (await fs.readFile(path.join(projectDir, name2), "utf8")).slice(0, 1e5);
      if (XETEX_MARKERS.some((marker) => head.includes(marker))) return true;
    } catch {
    }
  }
  return false;
}
function adjustEngine(parts, xetex, hasLatexmkrc) {
  if (hasLatexmkrc) return parts.filter((p) => p !== "-pdf");
  if (xetex) return parts.map((p) => p === "-pdf" ? "-xelatex" : p);
  return parts;
}
function logDigest(log) {
  const lines = log.split("\n");
  const errors = lines.filter(
    (l) => l.startsWith("!") || l.includes("Error") || l.includes("Fatal") || l.includes("Emergency")
  );
  const tail = lines.slice(-20);
  return errors.length > 0 ? [...errors.slice(-10), "\u2026\u2026", ...tail].join("\n") : tail.join("\n");
}
function toolLabel(parts) {
  if (parts.includes("-xelatex")) return "latexmk-xelatex";
  if (parts.includes("-pdf")) return "latexmk-pdf";
  return parts[0] ?? "none";
}
async function runCompile(parts, projectDir, timeoutSec, signal) {
  if (parts.length === 0) return { ok: false, tool: "none", logTail: "\u672A\u914D\u7F6E\u7F16\u8BD1\u547D\u4EE4" };
  try {
    await execFileAsync(parts[0], parts.slice(1), {
      cwd: projectDir,
      timeout: timeoutSec * 1e3,
      maxBuffer: 10 * 1024 * 1024,
      signal
    });
    return { ok: true, tool: toolLabel(parts), logTail: "\u7F16\u8BD1\u68C0\u67E5\u901A\u8FC7" };
  } catch (err) {
    const e = err;
    const log = `${e.stdout ?? ""}
${e.stderr ?? ""}`.trim();
    return { ok: false, tool: toolLabel(parts), logTail: logDigest(log || e.message) };
  }
}
async function compileCheck(inputDir, command, timeoutSec, signal) {
  const projectDir = await validateProjectDir(inputDir);
  const xetex = await needsXetex(projectDir);
  const hasLatexmkrc = await fileExists(path.join(projectDir, "latexmkrc")) || await fileExists(path.join(projectDir, ".latexmkrc"));
  const primary = adjustEngine(splitCommand(command), xetex, hasLatexmkrc);
  const first = await runCompile(primary, projectDir, timeoutSec, signal);
  if (first.ok) return first;
  if (xetex && !hasLatexmkrc && !primary.includes("-xelatex")) {
    const fallback = splitCommand(command).map((p) => p === "-pdf" ? "-xelatex" : p);
    const second = await runCompile(fallback, projectDir, timeoutSec, signal);
    if (second.ok) return second;
  }
  return first;
}
async function git(projectDir, args) {
  try {
    const { stdout } = await execFileAsync("git", ["-C", projectDir, ...args], {
      maxBuffer: 10 * 1024 * 1024
    });
    return { stdout: stdout.trim(), code: 0 };
  } catch (err) {
    const e = err;
    return { stdout: `${e.stdout ?? ""}
${e.stderr ?? ""}`.trim(), code: e.code ?? 1 };
  }
}
async function currentHead(projectDir) {
  const { stdout, code } = await git(projectDir, ["rev-parse", "HEAD"]);
  if (code !== 0) {
    await git(projectDir, ["init", "-q"]);
    await git(projectDir, ["config", "user.name", "PaperLab"]);
    await git(projectDir, ["config", "user.email", "paperlab@local"]);
    await git(projectDir, ["add", "-A"]);
    await git(projectDir, ["commit", "-q", "-m", "init: PaperLab \u81EA\u52A8\u521D\u59CB\u5316"]);
    const retry = await git(projectDir, ["rev-parse", "HEAD"]);
    return retry.stdout || "";
  }
  return stdout;
}
async function finishRevision(inputDir, summary, resolvedAnnotationIds) {
  const projectDir = await validateProjectDir(inputDir);
  const dot = path.join(projectDir, ".paperlab");
  const request = await readJson(
    path.join(dot, "revision-request.json"),
    {}
  );
  const baseCommit = request.baseCommit || await currentHead(projectDir);
  await git(projectDir, ["add", "-A"]);
  const commit = await git(projectDir, ["commit", "-q", "-m", summary]);
  let head = baseCommit;
  let note = "";
  if (commit.code === 0) {
    const rev = await git(projectDir, ["rev-parse", "HEAD"]);
    head = rev.stdout || baseCommit;
  } else {
    note = "\u6CA1\u6709\u68C0\u6D4B\u5230\u6587\u4EF6\u6539\u52A8\uFF0C\u672A\u521B\u5EFA\u65B0\u63D0\u4EA4\u3002";
  }
  const diff = await git(
    projectDir,
    ["diff", "--name-only", baseCommit, head]
  );
  const changedFiles = diff.code === 0 ? diff.stdout.split("\n").filter(Boolean) : [];
  const annFile = path.join(projectDir, "annotations.json");
  const annotations = await readJson(annFile, []);
  let resolvedCount = 0;
  for (const ann of annotations) {
    if (resolvedAnnotationIds.includes(ann.id) && ann.status === "open") {
      ann.status = "resolved";
      ann.resolvedIn = head;
      resolvedCount += 1;
    }
  }
  if (annotations.length > 0) await writeJson(annFile, annotations);
  await writeJson(path.join(dot, "revision-result.json"), {
    revisionId: head,
    summary,
    resolvedAnnotationIds,
    resolvedCount,
    changedFiles,
    baseCommit,
    headCommit: head,
    finishedAt: (/* @__PURE__ */ new Date()).toISOString(),
    note
  });
  return { revisionId: head, summary, changedFiles, resolvedCount, note };
}

// src/prompt.ts
var SYSTEM_PROMPT_SECTION = `
# PaperLab \u8BBA\u6587\u4FEE\u6539\u5DE5\u4F5C\u6D41

\u4F60\u6B63\u5728\u5E2E\u52A9\u4F5C\u8005\u8FED\u4EE3\u4FEE\u6539\u4E00\u7BC7 LaTeX \u8BBA\u6587\u3002\u4F5C\u8005\u5728\u7F51\u9875\u5DE5\u4F5C\u53F0\u4E2D\u9488\u5BF9\u8BBA\u6587\u6BB5\u843D\u7559\u4E0B\u4E86\u6279\u6CE8\uFF0C\u4F60\u7684\u4EFB\u52A1\u662F\u6839\u636E\u8FD9\u4E9B\u6279\u6CE8\u6539\u5199\u6E90\u6587\u4EF6\u3002

## \u6807\u51C6\u6D41\u7A0B\uFF08\u52A1\u5FC5\u6309\u987A\u5E8F\u6267\u884C\uFF09

1. \u8C03\u7528 \`paperlab_read_state\` \u8BFB\u53D6\u8BBA\u6587\u9879\u76EE\uFF1A\u6E90\u6587\u4EF6\u3001\u6279\u6CE8\u5217\u8868\u4E0E\u7F16\u8BD1\u72B6\u6001\u3002
2. \u53EA\u5904\u7406 \`status = "open"\` \u7684\u6279\u6CE8\u3002\u9010\u6761\u5BF9\u7167\u539F\u6587\uFF0C\u7ED9\u51FA\u6700\u5C0F\u4F46\u5145\u5206\u7684\u4FEE\u6539\uFF1B\u6CA1\u6709\u5BF9\u5E94\u6279\u6CE8\u7684\u5185\u5BB9\u4FDD\u6301\u539F\u6837\u3002
3. \u4F7F\u7528 \`paperlab_apply_edits\` \u5E94\u7528\u4FEE\u6539\u3002\`find\` \u5FC5\u987B\u662F\u6E90\u6587\u4EF6\u4E2D\u7684**\u539F\u6587\u9010\u5B57\u6458\u5F55**\u4E14**\u552F\u4E00\u5339\u914D**\uFF1B\u82E5\u5339\u914D\u5230\u591A\u5904\uFF0C\u8BF7\u52A0\u957F\u4E0A\u4E0B\u6587\u91CD\u65B0\u63D0\u4EA4\u3002
4. \u4FEE\u6539\u5B8C\u6210\u540E\u8C03\u7528 \`paperlab_compile_check\` \u9A8C\u8BC1\u8BBA\u6587\u53EF\u4EE5\u7F16\u8BD1\u3002\u82E5\u5931\u8D25\uFF0C\u8BFB\u53D6\u65E5\u5FD7\u5B9A\u4F4D\u9519\u8BEF\u5E76\u7EE7\u7EED\u4FEE\u590D\uFF0C\u76F4\u5230\u901A\u8FC7\u3002
5. \u6700\u540E\u8C03\u7528 \`paperlab_finish_revision\` \u63D0\u4EA4\u4FEE\u8BA2\uFF1A\`summary\` \u7528\u4E2D\u6587\u6982\u62EC\u672C\u6B21\u6539\u52A8\uFF0C\`resolvedAnnotationIds\` \u5217\u51FA\u672C\u6B21\u5DF2\u89E3\u51B3\u7684\u6279\u6CE8 id\u3002

## \u786C\u6027\u89C4\u5219

- \u53EA\u5141\u8BB8\u4FEE\u6539\u9879\u76EE\u76EE\u5F55\u5185\u7684 \`.tex\` / \`.bib\` / \`.sty\` / \`.cls\` / \`.bst\` / \`.bbl\` \u6587\u4EF6\u3002
- \u4FDD\u6301\u8BBA\u6587\u7684\u5B66\u672F\u8BED\u6C14\u3001\u516C\u5F0F\u8BB0\u53F7\u3001\u5F15\u7528\uFF08\\cite\uFF09\u4E0E\u56FE\u8868\u5F15\u7528\uFF08\\ref\uFF09\u4E0D\u53D8\uFF0C\u9664\u975E\u6279\u6CE8\u660E\u786E\u8981\u6C42\u4FEE\u6539\u3002
- \u4E0D\u8981\u6539\u52A8\u6807\u9898\u3001\u4F5C\u8005\u3001\u6587\u6863\u7C7B\u7B49\u4E0E\u6279\u6CE8\u65E0\u5173\u7684\u5143\u4FE1\u606F\u3002
- \u6279\u6CE8\u610F\u89C1\u4E92\u76F8\u77DB\u76FE\u65F6\uFF0C\u9009\u62E9\u4E0E\u8BBA\u6587\u6B63\u6587\u903B\u8F91\u6700\u4E00\u81F4\u7684\u65B9\u6848\uFF0C\u5E76\u5728 summary \u4E2D\u8BF4\u660E\u3002
- \u672A\u80FD\u6210\u529F\u89E3\u51B3\u7684\u6279\u6CE8\u4FDD\u6301 \`open\` \u72B6\u6001\uFF0C\u4E0D\u8981\u6807\u8BB0\u4E3A\u5DF2\u89E3\u51B3\u3002
`.trim();
function buildRevisionPrompt(projectDir, instruction) {
  const extra2 = instruction.trim() || "\u65E0";
  return [
    "\u8BF7\u6309\u7167 PaperLab \u8BBA\u6587\u4FEE\u6539\u5DE5\u4F5C\u6D41\uFF0C\u5BF9\u4EE5\u4E0B\u8BBA\u6587\u9879\u76EE\u6267\u884C\u4E00\u8F6E\u4FEE\u6539\u3002",
    "",
    `- \u9879\u76EE\u76EE\u5F55\uFF08\u7EDD\u5BF9\u8DEF\u5F84\uFF09\uFF1A${projectDir}`,
    `- \u4F5C\u8005\u989D\u5916\u8981\u6C42\uFF1A${extra2}`,
    "",
    "\u5148\u8C03\u7528 paperlab_read_state\uFF0C\u7136\u540E\u4F9D\u6B21\u5B8C\u6210\u4FEE\u6539\u3001\u7F16\u8BD1\u68C0\u67E5\u4E0E\u63D0\u4EA4\u3002"
  ].join("\n");
}

// src/server.ts
import { createServer } from "http";
function sendJson(res, status, body) {
  const text = JSON.stringify(body, null, 2);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(text)
  });
  res.end(text);
}
async function readBody(req, limit = 1e6) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buf.length;
    if (size > limit) throw new Error("\u8BF7\u6C42\u4F53\u8FC7\u5927");
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString("utf8");
}
function startTriggerServer(options) {
  const server = createServer(async (req, res) => {
    const url = req.url ?? "/";
    const parsed = new URL(url, "http://127.0.0.1");
    const pathname = parsed.pathname;
    try {
      if (req.method === "GET" && pathname.startsWith("/api/health")) {
        sendJson(res, 200, { ok: true, plugin: "dsh-paperlab", version: "0.1.0" });
        return;
      }
      if (req.method === "GET" && pathname === "/api/settings/model" && options.onGetModelSettings) {
        sendJson(res, 200, await options.onGetModelSettings());
        return;
      }
      if (req.method === "POST" && pathname === "/api/settings/model" && options.onSetModelSettings) {
        const raw = await readBody(req);
        let body;
        try {
          body = JSON.parse(raw);
        } catch {
          sendJson(res, 400, { detail: "\u8BF7\u6C42\u4F53\u4E0D\u662F\u5408\u6CD5 JSON" });
          return;
        }
        sendJson(res, 200, await options.onSetModelSettings(body));
        return;
      }
      if (req.method === "GET" && pathname === "/api/settings/models" && options.onListModels) {
        const provider = parsed.searchParams.get("provider") ?? "";
        sendJson(res, 200, await options.onListModels(provider));
        return;
      }
      if (req.method === "GET" && pathname === "/api/settings/efforts" && options.onListEfforts) {
        const provider = parsed.searchParams.get("provider") ?? "";
        const model = parsed.searchParams.get("model") ?? "";
        sendJson(res, 200, await options.onListEfforts(provider, model));
        return;
      }
      if (req.method === "GET" && pathname === "/api/settings/presets" && options.onListPresets) {
        sendJson(res, 200, await options.onListPresets());
        return;
      }
      if (req.method === "POST" && pathname === "/api/revisions") {
        const raw = await readBody(req);
        let payload;
        try {
          payload = JSON.parse(raw);
        } catch {
          sendJson(res, 400, { detail: "\u8BF7\u6C42\u4F53\u4E0D\u662F\u5408\u6CD5 JSON" });
          return;
        }
        if (typeof payload?.projectDir !== "string" || !payload.projectDir) {
          sendJson(res, 400, { detail: "\u7F3A\u5C11 projectDir" });
          return;
        }
        const acceptance = await options.onRevise({
          projectDir: payload.projectDir,
          instruction: typeof payload.instruction === "string" ? payload.instruction : "",
          preset: typeof payload.preset === "string" && payload.preset ? payload.preset : void 0
        });
        if (!acceptance.accepted) {
          sendJson(res, 409, { detail: acceptance.message });
          return;
        }
        sendJson(res, 202, acceptance);
        return;
      }
      sendJson(res, 404, { detail: `\u672A\u77E5\u7AEF\u70B9\uFF1A${req.method} ${pathname}` });
    } catch (err) {
      options.onLog("error", err instanceof Error ? err.message : String(err));
      sendJson(res, 500, { detail: err instanceof Error ? err.message : String(err) });
    }
  });
  server.on("error", (err) => {
    options.onLog("error", `HTTP \u89E6\u53D1\u670D\u52A1\u5668\u5F02\u5E38\uFF1A${err.message}`);
  });
  server.listen(options.port, "127.0.0.1", () => {
    options.onLog("info", `HTTP \u89E6\u53D1\u7AEF\u70B9\u5DF2\u5C31\u7EEA\uFF1Ahttp://127.0.0.1:${options.port}/api/revisions`);
  });
  return server;
}

// src/tools.ts
import { defineTool } from "@deepseek-ai/dsh-tools";
var renderText = (value) => [
  { type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }
];
function registerTools(ctx, config) {
  ctx.tools.register(
    defineTool({
      name: "paperlab_read_state",
      description: "\u8BFB\u53D6 PaperLab \u8BBA\u6587\u9879\u76EE\u7684\u5F53\u524D\u72B6\u6001\uFF1A\u6240\u6709 LaTeX/BibTeX \u6E90\u6587\u4EF6\u5185\u5BB9\u3001\u6279\u6CE8\u5217\u8868\u4E0E\u7F16\u8BD1\u72B6\u6001\u3002\u4FEE\u6539\u8BBA\u6587\u524D\u5FC5\u987B\u5148\u8C03\u7528\u672C\u5DE5\u5177\u3002",
      parameters: {
        projectDir: {
          type: "string",
          required: true,
          description: "\u8BBA\u6587\u9879\u76EE\u7684\u7EDD\u5BF9\u8DEF\u5F84"
        }
      },
      output: {
        schema: {
          type: "object",
          additionalProperties: false,
          properties: {
            projectDir: { type: "string", description: "\u9879\u76EE\u7EDD\u5BF9\u8DEF\u5F84" },
            mainTex: { type: "string", description: "\u4E3B tex \u6587\u4EF6\u76F8\u5BF9\u8DEF\u5F84" },
            files: {
              type: "array",
              description: "\u8BBA\u6587\u6E90\u6587\u4EF6",
              items: {
                type: "object",
                additionalProperties: false,
                properties: {
                  path: { type: "string", description: "\u76F8\u5BF9\u8DEF\u5F84" },
                  content: { type: "string", description: "\u6587\u4EF6\u5185\u5BB9" }
                }
              }
            },
            annotations: {
              type: "array",
              description: "\u5168\u90E8\u6279\u6CE8\uFF08\u53EA\u5904\u7406 status=open\uFF09",
              items: {
                type: "object",
                additionalProperties: false,
                properties: {
                  id: { type: "string" },
                  pid: { type: "string", description: "\u9884\u89C8\u6BB5\u843D\u951A\u70B9" },
                  excerpt: { type: "string", description: "\u88AB\u6279\u6CE8\u6BB5\u843D\u7684\u6587\u672C\u6458\u8981" },
                  comment: { type: "string", description: "\u6279\u6CE8\u5185\u5BB9" },
                  kind: { type: "string", description: "suggestion | issue | question" },
                  status: { type: "string", description: "open | resolved" }
                }
              }
            },
            compileOk: { type: "boolean", description: "\u6700\u8FD1\u4E00\u6B21\u7F16\u8BD1\u662F\u5426\u6210\u529F" }
          }
        },
        render: (_args, value) => renderText(value)
      },
      async execute(args) {
        const state = await readProjectState(args.projectDir);
        return {
          projectDir: state.projectDir,
          mainTex: state.mainTex,
          files: state.files,
          annotations: state.annotations.map((a) => ({
            id: a.id,
            pid: a.pid,
            excerpt: a.excerpt,
            comment: a.comment,
            kind: a.kind,
            status: a.status
          })),
          compileOk: state.compileOk
        };
      }
    })
  );
  ctx.tools.register(
    defineTool({
      name: "paperlab_apply_edits",
      description: "\u5BF9\u8BBA\u6587\u9879\u76EE\u4E2D\u7684\u6E90\u6587\u4EF6\u5E94\u7528\u4E00\u7EC4\u6587\u672C\u7F16\u8F91\u3002\u6BCF\u6761\u7F16\u8F91\u7684 find \u5FC5\u987B\u662F\u76EE\u6807\u6587\u4EF6\u4E2D\u7684\u539F\u6587\u9010\u5B57\u6458\u5F55\u4E14\u552F\u4E00\u5339\u914D\uFF1Breplace \u4E3A\u66FF\u6362\u540E\u7684\u6587\u672C\u3002\u5DE5\u5177\u4F1A\u62D2\u7EDD\u627E\u4E0D\u5230\u6216\u5339\u914D\u4E0D\u552F\u4E00\u7684\u7F16\u8F91\u3002",
      parameters: {
        projectDir: {
          type: "string",
          required: true,
          description: "\u8BBA\u6587\u9879\u76EE\u7684\u7EDD\u5BF9\u8DEF\u5F84"
        },
        edits: {
          type: "array",
          required: true,
          description: "\u8981\u5E94\u7528\u7684\u4E00\u7EC4\u7F16\u8F91",
          items: {
            type: "object",
            additionalProperties: false,
            properties: {
              path: {
                type: "string",
                required: true,
                description: "\u76F8\u5BF9\u9879\u76EE\u76EE\u5F55\u7684\u6587\u4EF6\u8DEF\u5F84\uFF08\u5982 main.tex\uFF09"
              },
              find: {
                type: "string",
                required: true,
                description: "\u6587\u4EF6\u4E2D\u9700\u8981\u66FF\u6362\u7684\u539F\u6587\uFF08\u5FC5\u987B\u552F\u4E00\u5339\u914D\uFF09"
              },
              replace: {
                type: "string",
                required: true,
                description: "\u66FF\u6362\u540E\u7684\u65B0\u6587\u672C"
              }
            }
          }
        }
      },
      output: {
        schema: {
          type: "object",
          additionalProperties: false,
          properties: {
            appliedCount: { type: "integer", description: "\u6210\u529F\u5E94\u7528\u7684\u7F16\u8F91\u6570" },
            outcomes: {
              type: "array",
              description: "\u6BCF\u6761\u7F16\u8F91\u7684\u7ED3\u679C",
              items: {
                type: "object",
                additionalProperties: false,
                properties: {
                  path: { type: "string" },
                  ok: { type: "boolean" },
                  message: { type: "string" }
                }
              }
            }
          }
        },
        render: (_args, value) => renderText(value)
      },
      async execute(args) {
        return applyEdits(args.projectDir, args.edits);
      }
    })
  );
  ctx.tools.register(
    defineTool({
      name: "paperlab_compile_check",
      description: "\u5728\u8BBA\u6587\u9879\u76EE\u76EE\u5F55\u4E2D\u8FD0\u884C\u914D\u7F6E\u597D\u7684 LaTeX \u7F16\u8BD1\u547D\u4EE4\uFF08\u9ED8\u8BA4 latexmk -pdf\uFF09\uFF0C\u9A8C\u8BC1\u4FEE\u6539\u540E\u7684\u8BBA\u6587\u53EF\u4EE5\u7F16\u8BD1\u3002\u8FD4\u56DE\u662F\u5426\u6210\u529F\u4EE5\u53CA\u65E5\u5FD7\u5C3E\u90E8\u3002",
      parameters: {
        projectDir: {
          type: "string",
          required: true,
          description: "\u8BBA\u6587\u9879\u76EE\u7684\u7EDD\u5BF9\u8DEF\u5F84"
        }
      },
      output: {
        schema: {
          type: "object",
          additionalProperties: false,
          properties: {
            ok: { type: "boolean", description: "\u7F16\u8BD1\u662F\u5426\u6210\u529F" },
            tool: { type: "string", description: "\u4F7F\u7528\u7684\u7F16\u8BD1\u547D\u4EE4" },
            logTail: { type: "string", description: "\u65E5\u5FD7\u5C3E\u90E8\uFF08\u5931\u8D25\u65F6\u7528\u4E8E\u5B9A\u4F4D\u9519\u8BEF\uFF09" }
          }
        },
        render: (_args, value) => renderText(value)
      },
      async execute(args, exec) {
        return compileCheck(
          args.projectDir,
          config.latexCommand,
          config.maxCompileTimeoutSec,
          exec.signal
        );
      }
    })
  );
  ctx.tools.register(
    defineTool({
      name: "paperlab_finish_revision",
      description: "\u5B8C\u6210\u4E00\u8F6E\u8BBA\u6587\u4FEE\u8BA2\uFF1A\u628A\u5F53\u524D\u6240\u6709\u6539\u52A8\u63D0\u4EA4\u4E3A git \u4FEE\u8BA2\uFF0C\u628A\u6307\u5B9A\u6279\u6CE8\u6807\u8BB0\u4E3A\u5DF2\u89E3\u51B3\uFF0C\u5E76\u5199\u56DE\u5DE5\u4F5C\u53F0\u53EF\u8BFB\u53D6\u7684\u4FEE\u8BA2\u7ED3\u679C\u3002summary \u7528\u4E2D\u6587\u6982\u62EC\u672C\u6B21\u4FEE\u6539\u3002",
      parameters: {
        projectDir: {
          type: "string",
          required: true,
          description: "\u8BBA\u6587\u9879\u76EE\u7684\u7EDD\u5BF9\u8DEF\u5F84"
        },
        summary: {
          type: "string",
          required: true,
          description: "\u672C\u6B21\u4FEE\u8BA2\u7684\u4E2D\u6587\u6458\u8981"
        },
        resolvedAnnotationIds: {
          type: "array",
          description: "\u672C\u6B21\u5DF2\u89E3\u51B3\u7684\u6279\u6CE8 id \u5217\u8868",
          items: { type: "string" }
        }
      },
      output: {
        schema: {
          type: "object",
          additionalProperties: false,
          properties: {
            revisionId: { type: "string", description: "git \u63D0\u4EA4 id" },
            summary: { type: "string" },
            changedFiles: { type: "array", items: { type: "string" } },
            resolvedCount: { type: "integer" },
            note: { type: "string" }
          }
        },
        render: (_args, value) => renderText(value)
      },
      async execute(args) {
        return finishRevision(
          args.projectDir,
          args.summary,
          args.resolvedAnnotationIds ?? []
        );
      }
    })
  );
}

// src/index.ts
var name = "dsh-paperlab";
var inject = ["tools", "systemPrompt", "agents", "agentDefaultModel", "llm"];
var Config = Schema.object({
  triggerPort: Schema.number().default(3923),
  latexCommand: Schema.string().default(
    "latexmk -pdf -interaction=nonstopmode -halt-on-error -file-line-error -quiet"
  ),
  maxCompileTimeoutSec: Schema.number().default(240)
});
async function readJson2(file) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return {};
  }
}
function lastTurnError(events) {
  for (let i = events.length - 1; i >= 0; i--) {
    const ev = events[i];
    if (ev.type !== "turn/end") continue;
    const reason = ev.data?.reason;
    if (reason?.kind === "error") {
      return reason.error?.message || reason.blockedReason || "\u6A21\u578B\u8BF7\u6C42\u5931\u8D25";
    }
    return null;
  }
  return null;
}
async function appendTrace(file, entry) {
  try {
    await appendFile(file, `${JSON.stringify(entry)}
`, "utf8");
  } catch {
  }
}
function toTraceEntry(event, callNames) {
  const ev = event;
  const data = ev.data ?? {};
  switch (ev.type) {
    case "assistant/chunk": {
      const chunk = data.chunk;
      if (!chunk) return null;
      if (chunk.type === "text-delta" && chunk.text) return { kind: "text", text: chunk.text };
      if (chunk.type === "reasoning-delta" && chunk.text) return { kind: "reasoning", text: chunk.text };
      if (chunk.type === "finish") return { kind: "finish", reason: chunk.reason?.kind ?? "done" };
      return null;
    }
    case "tool/call": {
      const callId = String(data.callId ?? "");
      const name2 = String(data.name ?? "");
      callNames.set(callId, name2);
      return {
        kind: "tool-call",
        callId,
        name: name2,
        args: String(data.arguments ?? "").slice(0, 2e3)
      };
    }
    case "tool/result": {
      const message = data.message;
      const callId = String(message?.callId ?? "");
      const name2 = callNames.get(callId) ?? "tool";
      const text = Array.isArray(message?.content) ? message.content.filter((block) => block?.type === "text").map((block) => String(block.text ?? "")).join("\n").slice(0, 2e3) : "";
      const error = data.error;
      return {
        kind: "tool-result",
        callId,
        name: name2,
        ok: !error,
        error: error ? String(error.code ?? error.name) : void 0,
        text
      };
    }
    case "turn/start":
      return { kind: "turn-start", turn: data.turn };
    case "turn/end": {
      const reason = data.reason;
      return {
        kind: "turn-end",
        reason: reason?.kind,
        error: reason?.error?.message ?? reason?.blockedReason
      };
    }
    case "step/start":
      return { kind: "step-start", turn: data.turn, step: data.step };
    case "step/end":
      return { kind: "step-end", turn: data.turn, step: data.step };
    default:
      return null;
  }
}
async function listPresetDirectories() {
  const roots = [];
  const addRoot = async (candidate) => {
    if (!candidate || roots.includes(candidate)) return;
    try {
      await access(candidate);
      roots.push(candidate);
    } catch {
    }
  };
  try {
    const entry = await realpath(process.argv[1] ?? "");
    let dir = path2.dirname(entry);
    for (let i = 0; i < 10; i++) {
      await addRoot(path2.join(dir, "node_modules", "@deepseek-ai", "dsh", "config", "agent-presets"));
      const parent = path2.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  } catch {
  }
  const npxRoot = path2.join(homedir(), ".npm", "_npx");
  try {
    for (const entry of await readdir(npxRoot)) {
      await addRoot(
        path2.join(npxRoot, entry, "node_modules", "@deepseek-ai", "dsh", "config", "agent-presets")
      );
    }
  } catch {
  }
  for (const custom of (process.env.PAPERLAB_PRESET_ROOTS ?? "").split(path2.delimiter)) {
    await addRoot(custom);
  }
  await addRoot(
    path2.join(process.env.DSH_HOME ?? path2.join(homedir(), ".dsh"), ".agent-presets")
  );
  const seen = /* @__PURE__ */ new Set();
  const presets = [];
  for (const root of roots) {
    let entries;
    try {
      entries = await readdir(root, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || seen.has(entry.name)) continue;
      seen.add(entry.name);
      let meta = {};
      try {
        const text = await readFile(path2.join(root, entry.name, "preset.yml"), "utf8");
        const name2 = /^name:\s*(.+)$/m.exec(text);
        const description = /^description:\s*(.+)$/m.exec(text);
        meta = {
          name: name2?.[1]?.trim(),
          description: description?.[1]?.trim()
        };
      } catch {
      }
      presets.push({
        id: entry.name,
        name: meta.name ?? entry.name,
        description: meta.description ?? ""
      });
    }
  }
  return presets.sort((a, b) => a.name.localeCompare(b.name));
}
function apply(ctx, config) {
  const logger = ctx.logger(name);
  ctx.systemPrompt.section({
    name: "paperlab-workflow",
    order: 150,
    text: SYSTEM_PROMPT_SECTION
  });
  registerTools(ctx, config);
  const running = /* @__PURE__ */ new Set();
  const getModelSettings = async () => {
    const current = ctx.agentDefaultModel.currentSelection();
    const providers = ctx.llm.listProviders().map((p) => ({ id: p.id, name: p.name }));
    let models = [];
    try {
      models = (await ctx.llm.listModels(current.provider)).map((m) => ({ id: m.id, name: m.name }));
    } catch {
    }
    let efforts = [];
    try {
      const resolved = await ctx.llm.resolveModelInfo(current.provider, current.model);
      efforts = (resolved.reasoning?.efforts ?? []).map((e) => ({ id: e.id, name: e.name }));
    } catch {
    }
    return {
      current: {
        provider: current.provider,
        model: current.model,
        reasoningEffort: current.reasoningEffort
      },
      providers,
      models,
      efforts
    };
  };
  const setModelSettings = async (body) => {
    const current = ctx.agentDefaultModel.currentSelection();
    const provider = typeof body.provider === "string" && body.provider ? body.provider : current.provider;
    const model = typeof body.model === "string" && body.model ? body.model : current.model;
    const effortRaw = body.reasoningEffort;
    const reasoningEffort = typeof effortRaw === "string" && effortRaw ? ReasoningEffortId(effortRaw) : void 0;
    const next = { provider, model, reasoningEffort };
    await ctx.agentDefaultModel.saveSelection(next);
    return { current: next };
  };
  const listModels = async (provider) => {
    try {
      return {
        models: (await ctx.llm.listModels(provider)).map((m) => ({ id: m.id, name: m.name }))
      };
    } catch {
      return { models: [] };
    }
  };
  const listEfforts = async (provider, model) => {
    try {
      const resolved = await ctx.llm.resolveModelInfo(provider, model);
      return {
        efforts: (resolved.reasoning?.efforts ?? []).map((e) => ({ id: e.id, name: e.name }))
      };
    } catch {
      return { efforts: [] };
    }
  };
  const listPresets = async () => ({ presets: await listPresetDirectories() });
  const server = startTriggerServer({
    port: config.triggerPort,
    onLog: (level, message) => {
      logger[level](message);
    },
    onGetModelSettings: getModelSettings,
    onSetModelSettings: setModelSettings,
    onListModels: listModels,
    onListEfforts: listEfforts,
    onListPresets: listPresets,
    onRevise: async (req) => {
      const projectDir = await validateProjectDir(req.projectDir);
      if (running.has(projectDir)) {
        return { accepted: false, message: "\u8BE5\u9879\u76EE\u5DF2\u6709\u4E00\u8F6E\u4FEE\u8BA2\u6B63\u5728\u8FDB\u884C" };
      }
      const sessionId = SessionId(`paperlab-${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`);
      const dot = path2.join(projectDir, ".paperlab");
      await mkdir(dot, { recursive: true });
      const baseCommit = await currentHead(projectDir);
      const requestFile = path2.join(dot, "revision-request.json");
      const existing = await readJson2(requestFile);
      await writeFile(
        requestFile,
        JSON.stringify(
          { ...existing, projectDir, instruction: req.instruction, baseCommit },
          null,
          2
        ),
        "utf8"
      );
      const selection = ctx.agentDefaultModel.currentSelection();
      const handle = await ctx.agents.create({
        sessionId,
        meta: {
          cwd: projectDir,
          ...req.preset ? { agentPreset: req.preset } : {}
        },
        agentOptions: {
          provider: selection.provider,
          model: selection.model
        },
        // 把 dsh 里保存的完整模型选择（含 reasoning effort/思考强度）
        // 安装到本次修订 agent 的请求组装上，而不是只复制 provider/model。
        setup: (agentCtx) => {
          installModelSelection(agentCtx, {
            current: selection,
            assembled: selection
          });
        }
      });
      const traceFile = path2.join(dot, "revision-trace.jsonl");
      await writeFile(traceFile, "", "utf8");
      const callNames = /* @__PURE__ */ new Map();
      const offTrace = ctx.on("session/event", (session, event) => {
        if (session.id !== sessionId) return;
        const entry = toTraceEntry(event, callNames);
        if (entry) void appendTrace(traceFile, { t: Date.now(), ...entry });
      });
      running.add(projectDir);
      handle.agent.followup(
        createUserMessage({
          content: [
            { type: "text", text: buildRevisionPrompt(projectDir, req.instruction) }
          ],
          source: { kind: "user" }
        })
      );
      logger.info(`\u4FEE\u8BA2\u5F00\u59CB\uFF1A${projectDir}\uFF08session ${sessionId}\uFF09`);
      void (async () => {
        const resultFile = path2.join(dot, "revision-result.json");
        try {
          await handle.agent.whenIdle();
          try {
            await access(resultFile);
          } catch {
            const turnError = lastTurnError(handle.agent.session.events);
            const head = await currentHead(projectDir);
            await writeFile(
              resultFile,
              JSON.stringify(
                turnError ? {
                  revisionId: "",
                  summary: "",
                  error: turnError,
                  resolvedAnnotationIds: [],
                  changedFiles: [],
                  baseCommit,
                  headCommit: baseCommit,
                  finishedAt: (/* @__PURE__ */ new Date()).toISOString(),
                  note: "turn-error"
                } : {
                  revisionId: head,
                  summary: "AI \u4FEE\u8BA2\u5B8C\u6210\uFF08agent \u672A\u663E\u5F0F\u8C03\u7528\u63D0\u4EA4\u5DE5\u5177\uFF0C\u5DF2\u81EA\u52A8\u6536\u5C3E\uFF09",
                  resolvedAnnotationIds: [],
                  changedFiles: [],
                  baseCommit,
                  headCommit: head,
                  finishedAt: (/* @__PURE__ */ new Date()).toISOString(),
                  note: "auto-finish"
                },
                null,
                2
              ),
              "utf8"
            );
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          logger.error(`\u4FEE\u8BA2\u5931\u8D25\uFF1A${message}`);
          await writeFile(
            resultFile,
            JSON.stringify(
              {
                revisionId: "",
                summary: "",
                error: message,
                resolvedAnnotationIds: [],
                changedFiles: [],
                baseCommit,
                headCommit: baseCommit,
                finishedAt: (/* @__PURE__ */ new Date()).toISOString()
              },
              null,
              2
            ),
            "utf8"
          );
        } finally {
          running.delete(projectDir);
          offTrace();
          await handle.dispose().catch(() => void 0);
          logger.info(`\u4FEE\u8BA2\u4F1A\u8BDD\u7ED3\u675F\uFF1A${sessionId}`);
        }
      })();
      return {
        accepted: true,
        sessionId,
        message: `\u5DF2\u53D7\u7406\uFF0CDeepSeek agent \u5F00\u59CB\u4FEE\u8BA2\uFF08session ${sessionId}\uFF09`
      };
    }
  });
  ctx.effect(() => () => {
    server.close();
  });
}
export {
  Config,
  apply,
  inject,
  name
};
