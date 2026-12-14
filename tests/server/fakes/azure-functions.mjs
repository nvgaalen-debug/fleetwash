// Nep van @azure/functions: registreert de handlers zodat de testserver (en tests) ze kan aanroepen.
export const ROUTES = (globalThis.__WASROUTE_ROUTES ||= []);
export const TIMERS = (globalThis.__WASROUTE_TIMERS ||= []);
export const app = {
  http(name, opts) { ROUTES.push({ name, route: opts.route || name, methods: opts.methods || ["GET"], handler: opts.handler }); },
  timer(name, opts) { TIMERS.push({ name, schedule: opts.schedule, handler: opts.handler }); },
};
