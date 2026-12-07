export const ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const SETTING_KEY_RE = /^[A-Za-z0-9_-]{1,64}$/;
export const SETTING_TYPES = ["boolean", "number", "select", "string"];
export const MAX_CODE_BYTES = 1_500_000;

function isObject(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function selectValues(setting) {
  return (setting.options || []).map((option) =>
    typeof option === "string" ? option : option && typeof option === "object" ? option.value : undefined
  );
}

function validateSetting(setting, index, seen) {
  const errors = [];
  if (!isObject(setting)) return [`settings[${index}] must be an object`];
  if (typeof setting.key !== "string" || !SETTING_KEY_RE.test(setting.key)) {
    errors.push(`settings[${index}].key must match ${SETTING_KEY_RE}`);
  } else if (seen.has(setting.key)) {
    errors.push(`settings[${index}].key is duplicated: ${setting.key}`);
  } else {
    seen.add(setting.key);
  }
  if (setting.label !== undefined && typeof setting.label !== "string") {
    errors.push(`settings[${index}].label must be a string`);
  }

  const type = setting.type || "boolean";
  if (!SETTING_TYPES.includes(type)) {
    errors.push(`settings[${index}].type must be one of ${SETTING_TYPES.join(", ")}`);
    return errors;
  }

  if (type === "boolean") {
    if (setting.default !== undefined && typeof setting.default !== "boolean") {
      errors.push(`settings[${index}].default must be a boolean`);
    }
    return errors;
  }

  if (type === "number") {
    for (const bound of ["min", "max", "step"]) {
      if (setting[bound] !== undefined && !Number.isFinite(Number(setting[bound]))) {
        errors.push(`settings[${index}].${bound} must be a number`);
      }
    }
    if (setting.default !== undefined) {
      if (!Number.isFinite(Number(setting.default))) {
        errors.push(`settings[${index}].default must be a number`);
      } else {
        const value = Number(setting.default);
        if (setting.min !== undefined && value < Number(setting.min)) {
          errors.push(`settings[${index}].default is below min`);
        }
        if (setting.max !== undefined && value > Number(setting.max)) {
          errors.push(`settings[${index}].default is above max`);
        }
      }
    }
    return errors;
  }

  if (type === "select") {
    if (!Array.isArray(setting.options) || setting.options.length === 0) {
      errors.push(`settings[${index}].options must be a non-empty array`);
    } else {
      setting.options.forEach((option, optionIndex) => {
        if (typeof option === "string") return;
        if (!isObject(option) || typeof option.value !== "string") {
          errors.push(`settings[${index}].options[${optionIndex}] must be a string or { value, label }`);
        } else if (option.label !== undefined && typeof option.label !== "string") {
          errors.push(`settings[${index}].options[${optionIndex}].label must be a string`);
        }
      });
      if (setting.default !== undefined && !selectValues(setting).includes(setting.default)) {
        errors.push(`settings[${index}].default must be one of the select options`);
      }
    }
    return errors;
  }

  if (setting.default !== undefined && typeof setting.default !== "string") {
    errors.push(`settings[${index}].default must be a string`);
  }
  return errors;
}

/*
 * Shared metadata validation for doctor, install and tests. It deliberately
 * accepts both plugin/extension metadata and theme metadata.
 */
export function validateMod(meta, options = {}) {
  const errors = [];
  if (!isObject(meta)) return ["metadata must be a JSON object"];

  if (typeof meta.id !== "string" || !ID_RE.test(meta.id)) {
    errors.push(`id must match ${ID_RE}`);
  }
  if (options.id !== undefined && options.id !== null && meta.id !== options.id) {
    errors.push(`id "${meta.id}" does not match "${options.id}"`);
  }
  if (typeof meta.name !== "string" || !meta.name.trim()) {
    errors.push("name must be a non-empty string");
  }
  if (meta.description !== undefined && typeof meta.description !== "string") {
    errors.push("description must be a string");
  }
  if (meta.kind !== undefined && !["plugin", "extension", "theme"].includes(meta.kind)) {
    errors.push('kind must be "plugin", "extension" or "theme"');
  }
  if (options.kind === "plugin" && meta.kind === "theme") {
    errors.push('kind "theme" is not valid for mods/plugins');
  }
  if (options.kind === "theme" && meta.kind !== undefined && meta.kind !== "theme") {
    errors.push(`kind "${meta.kind}" is not valid for mods/themes`);
  }
  if (meta.default !== undefined && typeof meta.default !== "boolean") {
    errors.push("default must be a boolean");
  }
  if (meta.swatch !== undefined) {
    if (!Array.isArray(meta.swatch) || meta.swatch.length < 2 || meta.swatch.some((color) => typeof color !== "string")) {
      errors.push("swatch must be an array of at least two CSS colors");
    }
  }

  if (meta.settings !== undefined) {
    if (!Array.isArray(meta.settings)) {
      errors.push("settings must be an array");
    } else {
      const seen = new Set();
      meta.settings.forEach((setting, index) => {
        errors.push(...validateSetting(setting, index, seen));
      });
    }
  }

  return errors;
}

export function validateCode(kind, id, code) {
  const errors = [];
  const max = MAX_CODE_BYTES;
  if (Buffer.byteLength(String(code || ""), "utf8") > max) {
    errors.push(`code is larger than ${max} bytes`);
  }
  if (kind === "theme") {
    if (!String(code).includes(`data-linerify-theme="${id}"`)) {
      errors.push(`theme CSS must be scoped with data-linerify-theme="${id}"`);
    }
  } else {
    if (!String(code).includes("Linerify.register(")) {
      errors.push("plugin code must call Linerify.register(...)");
    }
    if (/(^|\n)\s*(?:import|export)\s/.test(String(code))) {
      errors.push("plugins are concatenated: import/export are not supported");
    }
  }
  return errors;
}
