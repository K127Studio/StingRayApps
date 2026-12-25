/**
 * Types for writing apps, for your editor only: nothing here runs.
 * See templates/basic/index.js for how to use them from JavaScript.
 */

export type Data = Record<string, any>;
export type Id = string | number;

export type AppEvent = "beforeCreate" | "beforeUpdate" | "beforeDelete" | "afterCreate" | "afterUpdate" | "afterDelete" | "afterPublish" | "afterUnpublish";

export type FieldType = "string" | "text" | "richtext" | "integer" | "float" | "boolean" | "date" | "datetime" | "json" | "enum" | (string & {});

export interface Field {
  name: string;
  type: FieldType;
  required?: boolean;
  /** Has one value per language. */
  translatable?: boolean;
  /** The value itself holds every language, as JSON keyed by language, at the top or anywhere inside. */
  perLanguage?: boolean;
  enumValues?: string[];
  validation?: { minLength?: number; maxLength?: number; min?: number; max?: number; format?: string; [rule: string]: unknown };
  [other: string]: unknown;
}

/** The schema of the model the app was connected to. */
export interface Model {
  name: string;
  primaryKey: string;
  fields: Field[];
  relations: Data[];
  /** Records are published by hand; changes to a published one wait in a draft. */
  drafts?: boolean;
  /** Deleted records go to the trash first. */
  softDelete?: boolean;
  i18n: { enabled: boolean; locales: string[]; defaultLocale: string };
  [other: string]: unknown;
}

/** What run() can return: one, a list, or nothing. Done in order, with the permissions in app.json. */
export type Action =
  /** beforeCreate, beforeUpdate: change the data being saved. */
  | { type: "set"; data: Data }
  /** before events: refuse the operation. After events: fail without trying again. */
  | { type: "reject"; message: string }
  | { type: "log"; message: string }
  /** beforeCreate, beforeUpdate: adds data to the answer of the API without saving it: { data: {…}, apps: { "<app id>": data } }. "manual": the answer for the extension that asked. */
  | { type: "respond"; data: Data }
  /** Any HTTP call whose answer you do not need. */
  | { type: "request"; url: string; method?: string; headers?: Record<string, string>; json?: unknown; body?: string }
  | { type: "graphql"; url: string; query: string; variables?: Data; headers?: Record<string, string> }
  /** Without model and id: the record of this event. */
  | { type: "update"; model?: string; id?: Id; data: Data }
  | { type: "create"; model?: string; data: Data }
  | { type: "delete"; model?: string; id?: Id }
  | { type: "publish"; model?: string; id?: Id }
  | { type: "email"; to: string; subject: string; body: string; html?: string; replyTo?: string }
  /** Save values in this app's own settings. */
  | { type: "settings"; values: Data };

export interface Services {
  /** The normal fetch, limited to the hosts in permissions.network. */
  fetch(url: string | URL, init?: RequestInit): Promise<Response>;
  records: {
    /** The schema of any model. */
    model(name: string): Promise<Model>;
    query(model: string, payload?: { where?: Data; limit?: number; [option: string]: unknown }): Promise<{ data: Data[]; meta: Data }>;
    get(model: string, id: Id, options?: { locale?: string }): Promise<Data | null>;
    /** Translations by language; pending: with the ones waiting for publish on top. */
    translations(model: string, id: Id, options?: { pending?: boolean }): Promise<Record<string, Data>>;
    create(model: string, data: Data): Promise<Data>;
    update(model: string, id: Id, data: Data): Promise<Data>;
    delete(model: string, id: Id): Promise<void>;
    publish(model: string, id: Id): Promise<Data>;
    /** What this app remembers about a record (null at first), 200 KB at most. Nobody else reads it; deleted with the record. */
    notes(model: string, id: Id): Promise<any>;
    setNotes(model: string, id: Id, notes: unknown): Promise<void>;
  };
  /** The AI of Settings → AI, with permissions.ai. A refusal is final, a busy provider is worth another try: errors say so by themselves. */
  ai: {
    /** `keys`: ask for several named texts (`values`) instead of one (`text`). `input`: material to work on, never instructions. */
    generate(request: { instructions: string; input: unknown; keys?: string[]; temperature?: number }): Promise<{ text?: string; values?: Record<string, string>; provider: string; model?: string }>;
    /** Texts by any key, back with the same keys. `keep`: names to leave as they are. */
    translate(request: { texts: Record<string, string>; from: string; to: string; keep?: string[]; about?: string }): Promise<{ texts: Record<string, string>; provider: string; model?: string }>;
  };
  email: { send(message: { to: string; subject: string; body: string; html?: string; replyTo?: string }): Promise<void> };
  settings: { save(values: Data): Promise<void> };
  media: { upload(file: { name: string; type: string; data: Uint8Array | ArrayBuffer; alt?: string; folder?: number }): Promise<Data> };
}

export interface RequestInfo {
  id: string;
  at: string;
  method: string;
  /** Without the query string. */
  path: string;
  host: string | null;
  ip: string | null;
  /** Two letters, only behind Cloudflare. */
  country: string | null;
  userAgent: string | null;
  language: string | null;
  origin: string | null;
  referer: string | null;
  /** The headers, without the ones that carry credentials. */
  headers: Record<string, string>;
  user: { kind: "user" | "apiKey" | "public" | "system"; id: number | null; email: string | null; role: string; apiKey: string | null };
}

export interface Context {
  app: { id: string; version: string };
  /** "manual" when an admin runs the app on a record by hand, or an extension asks for it. */
  event: AppEvent | "manual";
  model: Model;
  /** null in beforeCreate. */
  id: Id | null;
  /** after: the record as saved (null in afterDelete). before: the stored record (null in beforeCreate). */
  record: Data | null;
  /** The record before an update, a publish or a delete. */
  previous: Data | null;
  /** beforeCreate, beforeUpdate: the incoming data. */
  data: Data | null;
  /** Names of the fields that change. */
  changed: string[];
  /** This app's settings and nobody else's, secrets in plain text. */
  settings: Data;
  /** What the admin chose for this model. */
  options: Data;
  /** "manual": what the extension that started this run sent along. null in every other case. */
  input: any;
  /** When it happened, also when the run is late or tried again. */
  at: string;
  /** Who asked for it. null without the "request" permission, or when nobody did (scheduled publishing). */
  request: RequestInfo | null;
  /** 1 on the first try. */
  attempt: number;
  /** Aborted when time is up. services.fetch already uses it. */
  signal: AbortSignal;
  services: Services;
  log(message: string): void;
  /** Same as returning { type: "reject" }, from anywhere. */
  reject(message: string): never;
}

export type Result = Action | (Action | null | undefined | false)[] | void | null;

export interface App {
  run(ctx: Context): Result | Promise<Result>;
  /** The "Test" button in the settings: throw, or return a message. */
  test?(ctx: Pick<Context, "settings" | "services" | "signal">): unknown;
  /** Back from the vendor's site: return the settings named in connect.saves. */
  connect?(ctx: { params: Record<string, string>; redirectUri: string; codeVerifier: string; settings: Data; services: Services; signal: AbortSignal }): Data | Promise<Data>;
}
