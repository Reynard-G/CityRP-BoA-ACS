import { DateTime } from 'luxon';
import { customType } from 'drizzle-orm/pg-core';

/**
 * timestamptz <-> Luxon DateTime. rc.3 hands fromDriver a Postgres SQL-format string
 * ('2026-04-09 04:53:33.950792+00'), not a JS Date, so we parse with fromSQL. The
 * instanceof Date branch is defensive in case a future codec reverts to Date parsing.
 */
export const luxonTimestamp = customType<{ data: DateTime; driverData: Date | string }>({
  dataType() {
    return 'timestamp with time zone';
  },
  fromDriver(value): DateTime {
    return value instanceof Date
      ? DateTime.fromJSDate(value)
      : DateTime.fromSQL(String(value), { zone: 'utc' });
  },
  toDriver(value: DateTime): string {
    return value.toISO()!;
  },
});
