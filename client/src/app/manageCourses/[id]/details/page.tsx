"use client";

import Input from "@/components/Inputs/Input";
import Toggle from "@/components/Inputs/Toggle";
import { Course, InitialCourseInfo } from "@/schema/course.types";
import { useState } from "react";
import api from "@/utils/axiosInstance";
import toast from "react-hot-toast";
import handleAxiosError from "@/utils/handleAxiosError";
import Button from "@/components/Buttons/Button";
import { difficultyOptions, visibilityOptions } from "@/constants/options";
import { useCourseContext } from "@/context/CourseContext";
import { toDateInput } from "@/utils/dueDate";
import { useAuth } from "@/context/AuthContext";

const EditInfoPage = () => {
  const { course, fetchCourse } = useCourseContext();
  // The server refuses demo accounts a visibility change: the demo courses are shared.
  const demo = useAuth().user?.demo === true;
  const [tempCourse, setTempCourse] = useState<Course | null>(course);
  // The toggle starts on when the course has either date.
  const [hasDates, setHasDates] = useState<boolean>(!!(course?.startDate || course?.endDate));
  const [prerequisite, setPrerequisite] = useState<string>("");

  if (!tempCourse) return null;
  const prerequisites = tempCourse.prerequisites ?? [];

  const updateCourse = (
    key: keyof InitialCourseInfo,
    value: InitialCourseInfo[keyof InitialCourseInfo]
  ) => {
    setTempCourse((prev) => {
      if (prev === null) return null;
      return { ...prev, [key]: value };
    });
  };

  const handleFormSubmit = async () => {
    try {
      // Only the form's fields: a stale copy of the member lists must never be sent back.
      const { title, description, price, visibility, difficulty, prerequisites, startDate, endDate } = tempCourse;
      // The toggle off means "no dates": "" is cleared to null by the server.
      const dates = hasDates ? { startDate, endDate } : { startDate: "", endDate: "" };
      const response = await api.put(`/courses/${tempCourse._id}`, {
        title, description, price, visibility, difficulty, prerequisites, ...dates,
      });
      toast.success(`Course ${response.data.title} is updated successfully!`);
      fetchCourse(tempCourse._id);
    } catch (error) {
      handleAxiosError(error);
    }
  };

  return (
    <main className="w-full flex flex-col gap-8">
      <form className="flex flex-col items-start gap-8 w-full">
        <div className="flex flex-col items-start gap-4 w-full">
          <h3 className="text-lms-purple-500">Basic Course Details</h3>
          <Input
            label={"Title"}
            name={"title"}
            type="text"
            required
            placeholder="Course Title"
            value={tempCourse.title}
            onChange={(e) => updateCourse("title", e.target.value)}
          />
          <Input
            label="Description"
            name="description"
            type="textarea"
            required
            extendedLabel="50 words max"
            placeholder="This course teaches ..."
            value={tempCourse.description}
            onChange={(e) => updateCourse("description", e.target.value)}
          />
          <Input
            label="Price"
            name="price"
            type="number"
            placeholder="Free"
            extendedLabel="$CAD"
            value={tempCourse.price ? tempCourse.price : ""}
            onChange={(e) => updateCourse("price", e.target.value)}
          />
          <Input
            type="select"
            label={"Course Visibility"}
            name={"course_visibility"}
            options={visibilityOptions}
            disabled={demo}
            description={demo ? "Demo accounts cannot change who can see the demo courses." : undefined}
            value={tempCourse.visibility ? tempCourse.visibility : "Default"}
            onChange={(e) => updateCourse("visibility", e.target.value)}
          />
        </div>

        {/* OPTIONAL COURSE DETAILS */}
        <div className="flex flex-col items-start gap-6 w-full">
          <h3 className="text-lms-purple-500">Optional Course Details</h3>
          <Input
            type="select"
            label="Course Difficulty"
            name="difficulty"
            options={difficultyOptions}
            value={tempCourse.difficulty}
            onChange={(e) => updateCourse("difficulty", e.target.value)}
          />

          <div className="flex flex-col gap-2">
            <div className="flex gap-4 items-center justify-start">
              <label htmlFor="hasDates" className="label-sm text-lms-black-600 font-semibold">
                This course has start and end dates?
              </label>
              <Toggle
                id="hasDates"
                on={hasDates}
                onClick={() => setHasDates((prev) => !prev)}
              />
            </div>
            {hasDates && (
              <>
                <Input
                  type="date"
                  label={"Start Date"}
                  name={"startDate"}
                  value={toDateInput(tempCourse.startDate)}
                  onChange={(e) => updateCourse("startDate", e.target.value)}
                />
                <Input
                  type="date"
                  label={"End Date"}
                  name={"endDate"}
                  value={toDateInput(tempCourse.endDate)}
                  onChange={(e) => updateCourse("endDate", e.target.value)}
                />
              </>
            )}
          </div>

          <Input
            type="adder"
            name={"prerequisites"}
            label={"Add Prerequisites"}
            placeholder="Prerequisite Name"
            className="w-full"
            description={
              "Please add all the prerequisites that are required to take this course, e.g. 'JavaScript', 'React', 'Node.js'"
            }
            value={prerequisite}
            maxLength={30}
            onChange={(e) => setPrerequisite(e.target.value)}
            handleAddObject={() => {
              // The server allows at most 10 prerequisites of 1-30 characters.
              const p = prerequisite.trim();
              if (!p || prerequisites.includes(p) || prerequisites.length >= 10) return;
              updateCourse("prerequisites", [...prerequisites, p]);
              setPrerequisite("");
            }}
            objects={prerequisites}
            handleRemoveObject={(removed) => updateCourse("prerequisites", prerequisites.filter((p) => p !== removed))}
          />
        </div>
        <Button
          text="Complete Edit"
          appearance="normal"
          onClick={() => handleFormSubmit()}
        />
      </form>
    </main>
  );
};

export default EditInfoPage;
