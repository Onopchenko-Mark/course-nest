import CardPrerequisites from "@/components/CourseCards/CardPrerequisites";
import DetailsRow from "@/components/CourseCards/DetailsRow";
import { InitialCourseInfo } from "@/schema/course.types";
import { ArrowUpRight } from "lucide-react";
import CourseCover from "./CourseCover";

type CreateCourseCardProps = {
  course: InitialCourseInfo;
};

const CreateCourseCard: React.FC<CreateCourseCardProps> = ({ course }) => {
  const { description, prerequisites, price, difficulty, title } = course;
  const croppedDescription =
    description.length >= 70 ? `${description.slice(0, 67)}...` : description;

  return (
    <div className="w-full overflow-hidden h-fit rounded-xl bg-white shadow-large lg:sticky lg:top-[10vh]">
      <div className="relative w-full">
        <CourseCover title={title || "Course Title"} />
        {prerequisites && <CardPrerequisites prerequisites={prerequisites} />}

        {/* BOTTOM SECTION */}
        <div className="w-full h-fit flex-col justify-start items-start gap-6 flex px-8 py-6">
          <div className="flex w-full justify-between items-start gap-4">
            <div className="h-fit flex-col justify-start items-start flex gap-2">
              <h3 className="text-lms-purple-500 [overflow-wrap:anywhere]">
                {title ? title : "Course Title"}
              </h3>
              <div className="label-sm text-lms-black-200 [overflow-wrap:anywhere]">
                {croppedDescription ? croppedDescription : "Course Description"}
              </div>
            </div>
            <h3 className="text-lms-purple-500 font-semibold">
              {Number(price) > 0 ? `$${price}` : "Free"}
            </h3>
          </div>
          {/* INFO SECTION */}
          <div className="w-full flex justify-between">
            <div className="flex flex-col gap-2 items-start justify-start">
              {difficulty && (
                <DetailsRow
                  text={difficulty}
                  icon={"level"}
                  highlightColor={
                    difficulty === "Beginner"
                      ? "green"
                      : difficulty === "Intermediate"
                      ? "yellow"
                      : "red"
                  }
                />
              )}
            </div>

            {/* ENROL NOW BUTTON */}
            <div className="flex h-fit shadow-small w-fit py-3 rounded-lg items-center justify-between gap-3 pl-8 pr-4 border-none bg-lms-black-600">
              <div className="label text-lms-white">Enrol Now</div>
              <ArrowUpRight color="white" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CreateCourseCard;
