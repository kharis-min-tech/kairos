import { formatDate } from '@kairos/core';
import type { FellowshipMeeting } from '@kairos/types';

export function localMeetingDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// Meeting dates are calendar days. The API serializes them as ISO timestamps.
function meetingDateKey(date: Date | string): string {
  return (date instanceof Date ? date.toISOString() : date).slice(0, 10);
}

export function groupFellowshipMeetings(meetings: readonly FellowshipMeeting[], today = new Date()) {
  const todayKey = localMeetingDate(today);
  const ordered = [...meetings].sort((a, b) =>
    meetingDateKey(a.meetingDate).localeCompare(meetingDateKey(b.meetingDate)),
  );
  return {
    upcoming: ordered.filter((meeting) => meetingDateKey(meeting.meetingDate) >= todayKey),
    past: ordered.filter((meeting) => meetingDateKey(meeting.meetingDate) < todayKey).reverse(),
  };
}

export function formatFellowshipMeetingDate(date: Date | string, long = false): string {
  return formatDate(
    meetingDateKey(date),
    long
      ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }
      : { weekday: 'short', day: 'numeric', month: 'short' },
  );
}

export function fellowshipMeetingCalendarDate(date: Date | string) {
  const key = meetingDateKey(date);
  return {
    day: formatDate(key, { day: 'numeric' }, ''),
    month: formatDate(key, { month: 'short' }, ''),
  };
}
