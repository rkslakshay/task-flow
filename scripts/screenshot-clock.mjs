/**
 * Loaded with `node --import` into the seed and server processes that `npm run screenshots`
 * starts, and nowhere else. It shifts this process's clock by TASKFLOW_SCREENSHOT_CLOCK_OFFSET_MS
 * so the demo data and the browser agree on a fixed time of day (10:00) and the screenshots do
 * not depend on when they were taken. The date itself is still today's. Time keeps running.
 */
const offset = Number(process.env.TASKFLOW_SCREENSHOT_CLOCK_OFFSET_MS);

if (Number.isFinite(offset) && offset !== 0) {
  const RealDate = Date;
  const realNow = RealDate.now.bind(RealDate);
  /** Behaves like Date; only "now" (no arguments, Date.now(), Date()) is shifted. */
  function ShiftedDate(...args) {
    if (!new.target) return new RealDate(realNow() + offset).toString();
    return args.length ? new RealDate(...args) : new RealDate(realNow() + offset);
  }
  // Every static (parse, UTC, ...) as an own property: some runtimes copy only own properties.
  for (const key of Reflect.ownKeys(RealDate)) {
    if (key === "length" || key === "name") continue;
    Object.defineProperty(ShiftedDate, key, Object.getOwnPropertyDescriptor(RealDate, key));
  }
  Object.defineProperty(ShiftedDate, "now", { value: () => realNow() + offset, writable: true, configurable: true });
  globalThis.Date = ShiftedDate;
}
