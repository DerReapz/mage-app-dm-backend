// Version of the serialized, edition-specific `sheet` payload.
// This is deliberately separate from editionId and from the JSON backup
// envelope's own `version` field. The edition registry will declare which
// versions each edition can read/write and which migrations are available.
export const DEFAULT_SCHEMA_VERSION = 1;

// Schema versions are positive safe integers so they can be compared and
// incremented without floating-point ambiguity.
export const isValidSchemaVersion = (value) =>
  Number.isSafeInteger(value) && value >= 1;

// Keep valid future versions intact. Older clients must not silently downgrade
// a record merely because they do not yet recognise its schema version.
export const resolveSchemaVersion = (value) =>
  isValidSchemaVersion(value) ? value : DEFAULT_SCHEMA_VERSION;
