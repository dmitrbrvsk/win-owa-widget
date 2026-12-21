import { afterAll, beforeAll } from 'vitest';

// Local times are made with the Date constructor, so the tests run in a fixed zone: the same
// answers on a developer machine and on CI. (Moscow has no daylight saving; Berlin is used where it matters.)
const realTZ = process.env.TZ;

beforeAll(() => {
    process.env.TZ = 'Europe/Moscow';
});

afterAll(() => {
    if (realTZ === undefined) delete process.env.TZ;
    else process.env.TZ = realTZ;
});

export const time = (fn: () => unknown) => {
    const t = performance.now();
    fn();
    return performance.now() - t;
};
