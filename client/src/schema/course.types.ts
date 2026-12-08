import { Announcement } from "./announcement.types";
import  Assignment  from "./assignment.types";
import  Module  from "./module.types";
import { User } from "./user.types";

// Course object sent to the backend when creating a new course
export interface InitialCourseInfo {
  image: string;
  title: string;
  description: string;
  price: string;
  difficulty?: "Beginner" | "Intermediate" | "Advanced";
  // ISO date-times from the server, "YYYY-MM-DD" while edited, null once cleared
  startDate?: string | null;
  endDate?: string | null;
  prerequisites: string[];
  visibility: "Public" | "Private";
}

export type CourseRole = "instructor" | "ta" | "student" | null;

// This is what the course object looks like when it's fetched from the server
export interface Course extends InitialCourseInfo {
  _id: string;
  instructor: User;
  students: User[];
  // Staff views only
  tas?: User[];
  modules: Module[];
  assignments: Assignment[];
  announcements: Announcement[];
  updatedAt: string;
  // Additional visibility options are available for the instructor
  status: "Published" | "Draft" | "Archived";
  // The caller's role: sent by GET /courses/:id and by the My Courses list
  role?: CourseRole;
}
