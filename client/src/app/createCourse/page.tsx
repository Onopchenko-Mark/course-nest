"use client";
import { useRef, useState } from "react";
import Toggle from "@/components/Inputs/Toggle";
import Button from "@/components/Buttons/Button";
import { InitialCourseInfo } from "@/schema/course.types";
import api from "@/utils/axiosInstance";
import toast from "react-hot-toast";
import { useRouter } from "next/navigation";
import handleAxiosError from "@/utils/handleAxiosError";
import useProtectedPage from "@/hooks/useProtectedPage";
import CreateCourseCard from "../../components/CourseCards/CreateCourseCard";
import Input from "@/components/Inputs/Input";
import { difficultyOptions, visibilityOptions } from "@/constants/options";

const CreateCoursePage = () => {
  const [hasDates, setHasDates] = useState<boolean>(false);
  // The prerequisite being typed, before it is added to the course
  const [prerequisite, setPrerequisite] = useState<string>("");
  const [course, setCourse] = useState<InitialCourseInfo>({
    title: "",
    description: "",
    price: "",
    image: "",
    prerequisites: [],
    visibility: "Public",
  });
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const inFlight = useRef(false); // set synchronously, so a second click in the same frame is ignored

  const updateCourse = (
    key: keyof InitialCourseInfo,
    value: InitialCourseInfo[keyof InitialCourseInfo]
  ) => {
    setCourse((prev) => ({ ...prev, [key]: value }));
  };

  const handleFormSubmit = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setCreating(true);
    try {
      // The toggle off means "no dates": "" is stored as null by the server.
      const body = hasDates ? course : { ...course, startDate: "", endDate: "" };
      const response = await api.post("/courses/", body);
      const { title, _id } = response.data;
      toast.success(`Course ${title} created successfully!`);
      router.replace(`/manageCourses/${_id}/modules`);
      // Stay disabled until the page unmounts.
    } catch (error) {
      handleAxiosError(error);
      inFlight.current = false;
      setCreating(false);
    }
  };

  const checkAuth = useProtectedPage();
  if (checkAuth) return checkAuth;

  return (
    <main className="w-full p-page flex flex-col gap-8">
      <h2>Create Course</h2>
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[2fr_1fr_2fr] lg:gap-12">
        <form className="flex flex-col items-start gap-8 w-full min-w-0">
          <div className="flex flex-col items-start gap-4 w-full">
            <h3 className="text-lms-purple-500">Basic Course Details</h3>
            <Input
              label={"Title"}
              name={"title"}
              type="text"
              required
              placeholder="Course Title"
              value={course.title}
              onChange={(e) => updateCourse("title", e.target.value)}
            />
            <Input
              label="Description"
              name="description"
              type="textarea"
              required
              extendedLabel="50 words max"
              placeholder="This course teaches ..."
              value={course.description}
              onChange={(e) => updateCourse("description", e.target.value)}
            />
            <Input
              label="Price"
              name="price"
              type="number"
              min={0}
              step="0.01"
              placeholder="Free"
              extendedLabel="$CAD"
              value={course.price}
              onChange={(e) => {
                const value = e.target.value;
                // Empty means free; otherwise only non-negative numbers.
                if (value !== "" && !(Number(value) >= 0)) return;
                updateCourse("price", value);
              }}
            />
            <Input
              type="select"
              label={"Course Visibility"}
              name={"course_visibility"}
              options={visibilityOptions}
              value={course.visibility}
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
              value={course.difficulty}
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
                    value={course.startDate || ""} // Access startDate directly
                    onChange={(e) => updateCourse("startDate", e.target.value)} // Update startDate directly
                  />
                  <Input
                    type="date"
                    label={"End Date"}
                    name={"endDate"}
                    value={course.endDate || ""} // Access endDate directly
                    onChange={(e) => updateCourse("endDate", e.target.value)} // Update endDate directly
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
                if (!p || course.prerequisites.includes(p) || course.prerequisites.length >= 10)
                  return;
                updateCourse("prerequisites", [...course.prerequisites, p]);
                setPrerequisite("");
              }}
              objects={course.prerequisites}
              handleRemoveObject={(prerequisite) => {
                updateCourse(
                  "prerequisites",
                  course.prerequisites.filter((p) => p !== prerequisite)
                );
              }}
            />
          </div>
          <Button
            text={creating ? "Creating..." : "Next: Create Material"}
            appearance="normal"
            disabled={creating}
            onClick={() => handleFormSubmit()}
          />
        </form>
        {/* Placeholder middle column for visual white space (desktop only) */}
        <div className="hidden lg:block" aria-hidden="true"></div>
        <CreateCourseCard course={course} />
      </div>
    </main>
  );
};

export default CreateCoursePage;
