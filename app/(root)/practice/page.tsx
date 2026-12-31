import LanguagePractice from "@/components/LanguagePractice";
import { getCurrentUser } from "@/lib/actions/auth.action";

const Page = async () => {
  const user = await getCurrentUser();

  return <LanguagePractice userName={user?.name || "Learner"} />;
};

export default Page;
