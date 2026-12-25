/** @type {import("../../types/stingray").App} */
export default {
  run({ event, model, id, record, settings, options }) {
    // options.title is the name of the field the admin picked: the app never needs to know the model.
    const title = record[options.title];
    return [
      { type: "request", url: settings.url, json: { event, model: model.name, id, title } },
      { type: "log", message: `Sent "${title}"` },
    ];
  },
};
