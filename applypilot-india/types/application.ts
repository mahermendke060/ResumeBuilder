import type { ApplicationStatus } from "@prisma/client";

export type { ApplicationStatus };

export interface ApplicationRow {
  id: string;
  status: ApplicationStatus;
  matchScore: number | null;
  appliedAt: string | null;
  followUpAt: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  job: {
    id: string;
    company: string;
    title: string;
    location: string | null;
    jobUrl: string | null;
  };
  resumeVersion: {
    id: string;
    label: string;
  } | null;
}

export interface ApplicationListResponse {
  items: ApplicationRow[];
  total: number;
  limit: number;
  offset: number;
}
