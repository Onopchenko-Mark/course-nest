# CourseNest features in detail

What each feature does, every limit, and what the demo holds. The short version is in the [README](../README.md#features).

- [Features](#features)
- [The demo](#the-demo)

## Features

- **Courses and modules:** instructors create courses (draft, published, archived; public or private) and organise them into modules they can reorder. Students join public courses and can leave a course.
- **Files:** course material, submissions and feedback files are stored in MongoDB (GridFS) and served only to course members.
- **Limits:** so one account cannot fill the database, a user teaches at most 20 courses (10 new ones an hour), a course has at most 100 modules, each user's uploads total at most 50 MB, instructors make at most 30 uploads (module, assignment and exercise creates and file additions) per 10 minutes, and a submission holds at most 10 files and 25 MB with 30 submits per 10 minutes. Every API request but the health check also counts toward 600 per minute per client address; more answer 429.
- **Announcements** posted, edited and deleted by the instructor or a TA.
- **Assignments:** due dates with a time of day, file and comment submissions with resubmission until graded, late work accepted and flagged, grading with mark, feedback and feedback files, and per-assignment grade release (students see the mark only once it is released).
- **Gradebook:** students x graded items with weighted totals (current grade and final so far), CSV export, a weight chart with the unallocated remainder, and withdrawn students kept on record. Students see their own released grades.
- **Quizzes:** multiple-choice quizzes with an optional time limit, one auto-marked attempt, answers revealed after the due date or release; results count in the gradebook.
- **Coding exercises** (JavaScript, Python, Java): starter code and hidden tests uploaded by the instructor, and an in-browser editor. "Run" executes the code with the hidden tests on a self-hosted [Piston](https://github.com/engineer-man/piston) runner behind the API. Only demo accounts, accounts that sign in with Google (a verified email) and accounts at least 24 hours old can run code; newer accounts get 403 "New accounts can run code 24 hours after sign-up". Each user may start 10 runs a minute and 200 a day (counted from their first run). Students see only whether the tests passed; the instructor and TAs see the full output. They do not count toward grades.
- **Documents:** one collaborative course document per course, edited together in real time over Socket.IO. Images are stored in the document: up to 1 MB each and 3 MB per document.
- **TAs:** the instructor adds students and TAs by email; TAs grade, release marks and manage announcements, and see only the tabs they can use.
- **Deadlines:** a `/dashboard` with everything due in the next 14 days across your courses (plus overdue work from the last week), and each course's next deadlines beside its pages. Instructors and TAs also see what is due in the courses they run and a "To grade" list: per assignment, the submissions still waiting for a mark and how many were late.
- **Accounts:** email and password sign-up, profiles with a picture, and "Continue with Google" when the server is configured for it (see [Google sign-in](DEVELOPMENT.md#google-sign-in)). Sign-in and sign-up are rate limited per client address: 100 sign-in requests, 10 failed sign-ins per account and 20 sign-ups per 15 minutes; more answer 429. Changing the email or an existing password needs the current password.

## The demo

When the frontend is built with `NEXT_PUBLIC_DEMO=true`, the landing and login pages offer "Try the demo" with two shared accounts (password `coursenest-demo` for both, public by design):

| Button | Email | Role |
| --- | --- | --- |
| Instructor | `instructor@demo.coursenest.dev` | Instructor of "Intro to Programming (Demo)" |
| Student | `student@demo.coursenest.dev` | A student in it |

The course also has a TA (`ta@demo.coursenest.dev`, same password) and six classmates who cannot sign in, so the gradebook looks real: four modules with files, announcements, a released and an unreleased graded assignment (with a few submissions still to grade) and an upcoming one with early submissions, a past quiz with attempts and an upcoming one, a coding exercise per language and the shared course document. Due dates are relative to the day it is seeded. The demo instructor also teaches two small public courses the student has not joined, so Explore has courses to join.

Demo accounts cannot change their username, email or password, delete or leave courses, or change a course's status (draft, published, archived) or visibility (403), so no visitor can hide the demo courses from the others; everything else works, including a profile picture. Demo accounts never see other users' email addresses: member lists, the gradebook and its CSV, submissions and quiz attempts show names only.

The demo course is private, so other users cannot join it from Explore; anyone can join the two public demo courses, and what they do there is deleted with them at the next reset. [Demo data](DEVELOPMENT.md#demo-data) covers seeding and resetting it; production resets it every night (see [Demo accounts](DEPLOY.md#demo-accounts)).
