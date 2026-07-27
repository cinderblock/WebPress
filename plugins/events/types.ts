export interface Venue {
  name: string;
  address: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
}

export interface EventFull {
  id: number;
  path: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  timezone: string;
  descriptionHtml: string;
  cost: string | null;
  website: string | null;
  isVirtual: boolean;
  virtualUrl: string | null;
  venue: Venue | null;
  organizer: string | null;
  categories: string[];
  image: string | null;
}

/** Slim shape for the calendar and landing pages — no description HTML. */
export interface EventSlim {
  id: number;
  path: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  isVirtual: boolean;
  venue: string | null;
  categories: string[];
  excerpt: string;
}
