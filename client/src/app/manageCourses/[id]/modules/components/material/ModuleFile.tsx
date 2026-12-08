"use client";
import File from "@/schema/file.types";
import ModuleMaterial from "./ModuleMaterial";
import { deleteFileFromModule } from "../../../../services/moduleService";
import { useCourseContext } from "@/context/CourseContext";
import Module from "@/schema/module.types";
import handleAxiosError from "@/utils/handleAxiosError";
import toast from "react-hot-toast";
import { useState } from "react";
import FileView from "@/components/Files/FileView";
import getFileIcon from "@/utils/getFileIcon";
import ConfirmDeleteModal from "@/components/layouts/ConfirmDeleteModal";

type ModuleFileProps = {
  file: File;
  module: Module;
};

const ModuleFile = ({ file, module }: ModuleFileProps) => {
  const { course, role, fetchCourse } = useCourseContext();
  const { filename, contentType } = file;
  const [isViewing, setIsViewing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const FileIcon = getFileIcon(contentType);

  const handleViewFile = async () => {
    setIsViewing(true);
  };

  const handleDeleteFile = async () => {
    if (!course) return;

    try {
      await deleteFileFromModule(course._id, module._id, file._id);
      toast.success(
        `File "${filename}" deleted successfully from ${module.title}`
      );
      fetchCourse(course._id);
    } catch (error) {
      handleAxiosError(error);
    }
  };

  return (
    <>
      {isViewing && <FileView file={file} setIsViewing={setIsViewing} />}
      {confirming && (
        <ConfirmDeleteModal
          title="Delete File?"
          confirmText="Delete File"
          onConfirm={handleDeleteFile}
          closeModal={() => setConfirming(false)}
        >
          Are you sure you want to delete the file <span className="label-bold">{filename}</span> from the module{" "}
          <span className="label-bold">{module.title}</span>?
        </ConfirmDeleteModal>
      )}
      <ModuleMaterial
        title={filename}
        Icon={FileIcon}
        handleClick={handleViewFile}
        handleDelete={role === "instructor" ? () => setConfirming(true) : undefined}
      />
    </>
  );
};

export default ModuleFile;
