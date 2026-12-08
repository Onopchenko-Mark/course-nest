import { History } from "lucide-react";
import IconButton from "../Buttons/IconButton";
import LinkButton from "../Buttons/LinkButton";
import DetailsRow from "./DetailsRow";
import { CommonCardProps } from "./Card";
import { useState } from "react";
import api from "@/utils/axiosInstance";
import toast from "react-hot-toast";
import handleAxiosError from "@/utils/handleAxiosError";
import Button from "../Buttons/Button";
import Modal from "../layouts/Modal";
import { formatDateTime } from "@/utils/dueDate";
import { plural } from "@/utils/quiz";

const ManageCourseCard = ({ course, onDelete }: CommonCardProps) => {
  const { _id, title, visibility, difficulty, students, price, updatedAt } =
    course;
  // My Courses also lists the courses the caller assists in; a TA cannot delete them
  const isTa = course.role === "ta";

  const [deleteModalOpen, setDeleteModalOpen] = useState<boolean>(false);

  const handleDelete = async () => {
    try {
      await api.delete(`/courses/${_id}`);
      toast.success("Course deleted");
      setDeleteModalOpen(false);
      onDelete?.();
    } catch (error) {
      handleAxiosError(error);
    }
  };

  return (
    <>
      {/* INTERACTION ICONS */}
      {!isTa && (
        <div className="flex flex-col gap-2 items-center absolute top-4 right-4">
          <IconButton
            icon="trash"
            ariaLabel={`Delete course ${title}`}
            onClick={() => setDeleteModalOpen(true)}
          />
        </div>
      )}

      {/* TITLE SECTION */}
      <div className="min-w-0 h-fit flex-col justify-start items-start flex">
        <div className="flex min-w-0 gap-2 items-center">
          <h3 className="min-w-0 text-lms-black-600 [overflow-wrap:anywhere]">
            {title}
          </h3>
          {isTa && (
            <span className="shrink-0 label-sm px-2 rounded-full bg-purple-100 text-lms-purple-600">
              TA
            </span>
          )}
        </div>
      </div>
      {/* INFO SECTION */}
      <div className="grid grid-cols-2 w-full h-fit gap-2 place-content-center">
        {course.status === "Published" && (
          <DetailsRow
            text={visibility}
            icon="status"
            highlightColor={
              visibility === "Public" || visibility === "Private"
                ? "green"
                : visibility === "Draft"
                ? "yellow"
                : "red"
            }
          />
        )}

        {difficulty && <DetailsRow text={difficulty} icon="level" />}
        {course.status === "Published" && (
          <DetailsRow
            text={students.length ? plural(students.length, "student") : "No students"}
            icon="students"
          />
        )}
        <DetailsRow text={price ? `$${price}` : "Free"} icon="price" />
      </div>
      {/* BUTTON SECTION */}
      <div className="mt-auto flex flex-wrap justify-between items-center gap-4 w-full">
        <div className="flex h-fit gap-2 items-center">
          <History color="var(--black-100)" />
          <div className="label-sm whitespace-nowrap" data-testid="updated-at">
            Updated: <br />
            {formatDateTime(updatedAt)}
          </div>
        </div>
        <LinkButton text={"Enter"} href={`/manageCourses/${_id}/modules`} />
      </div>

      {deleteModalOpen && (
        <Modal
          title="Delete course?"
          closeModal={() => setDeleteModalOpen(false)}
          footer={
            <>
              <Button text="Cancel" appearance="hollow" onClick={() => setDeleteModalOpen(false)} />
              <Button text="Delete course" onClick={handleDelete} />
            </>
          }
        >
          <div className="label text-center [overflow-wrap:anywhere]">
            Are you sure you want to delete the course{" "}
            <span className="label-bold">{title}</span>? Its modules,
            assignments, quizzes, coding exercises, announcements, student
            submissions, grades and files are deleted with it.
            <br />
            This action cannot be undone!
          </div>
        </Modal>
      )}
    </>
  );
};

export default ManageCourseCard;
