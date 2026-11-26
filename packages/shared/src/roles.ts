/**
 * Meeting roles (see docs/architecture – section 7.1).
 * Owner belongs to a Room; the others belong to a Meeting. A room owner is Host by default.
 */
export const MeetingRole = {
  Host: 'HOST',
  Moderator: 'MODERATOR',
  Participant: 'PARTICIPANT',
  Guest: 'GUEST',
} as const;

export type MeetingRole = (typeof MeetingRole)[keyof typeof MeetingRole];
