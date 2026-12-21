// Use the same time zone locally and in CI before any worker builds local calendar dates.
export default function setup() {
    process.env.TZ = 'Europe/Moscow';
}
