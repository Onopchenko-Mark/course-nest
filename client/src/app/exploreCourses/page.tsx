"use client";

import Card from "@/components/CourseCards/Card";
import SearchBar from "@/components/Inputs/SearchBar";
import { Course } from "@/schema/course.types";
import { useState } from "react";
import useLoadCourses from "@/hooks/useLoadCourses";
import LoadingSpinner from "@/components/layouts/LoadingSpinner";
import Button from "@/components/Buttons/Button";
import LinkButton from "@/components/Buttons/LinkButton";
import Link from "next/link";
import EmptyState, { emptyLink } from "@/components/EmptyState";
import LoadError from "@/components/LoadError";

const ExplorePage = () => {
  const [search, setSearch] = useState<string>("");
  const [bufferSearch, setBufferSearch] = useState<string>("");
  const { courses, loadingCourses, failed, refetch } = useLoadCourses({ coursesType: "public" });

  if (loadingCourses) return <LoadingSpinner text="Loading courses..." />;

  const all = Array.isArray(courses) ? courses : [];
  const shown = all.filter((course: Course) => course.title.toLowerCase().includes(search.toLowerCase()));

  return (
    <div className="py-16 px-gutter flex items-center justify-center flex-col gap-12">
      {/* title */}
      <header className="max-w-full flex items-center justify-center flex-col gap-6">
        <h1 className="text-center">Explore Courses</h1>

        {/* search bar */}
        <SearchBar
          placeholder="Find the course that's right for you"
          value={bufferSearch}
          onChange={(e) => setBufferSearch(e.target.value)}
          onClick={() => setSearch(bufferSearch)}
        />
      </header>

      {failed ? (
        <LoadError text="Could not load courses." onRetry={refetch} className="max-w-2xl" />
      ) : !all.length ? (
        <EmptyState
          art="nest"
          className="max-w-2xl"
          title="No courses to join yet"
          text="Public courses show up here as soon as their instructor publishes them. You can also start your own."
        >
          <LinkButton text="Create a course" href="/createCourse" />
          <Link href="/currentCourses" className={emptyLink}>
            See my enrollments
          </Link>
        </EmptyState>
      ) : !shown.length ? (
        <EmptyState art="nest" className="max-w-2xl" title={`No courses match "${search}"`} text="Try a shorter search or another word from the course title.">
          <Button
            text="Clear search"
            appearance="hollow"
            onClick={() => {
              setSearch("");
              setBufferSearch("");
            }}
          />
        </EmptyState>
      ) : (
        <div className="w-full h-fit grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {shown.map((course: Course) => (
            <Card key={course._id} type="explore" course={course} />
          ))}
        </div>
      )}
    </div>
  );
};

export default ExplorePage;
