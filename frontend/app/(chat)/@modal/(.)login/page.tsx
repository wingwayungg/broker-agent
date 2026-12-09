import { LoginDialog } from "@/app/_components/LoginDialog";
import { LoginForm } from "@/app/_components/LoginForm";

// A soft navigation to /login from the chat lands here, with the chat still
// rendered behind. A direct visit or reload gets app/login/page.tsx instead.
// Only a signed-out visitor is offered the link, and a thread needs a session,
// so the page behind is always `/` and returning there is the callback.
export default function LoginModal() {
    return (
        <LoginDialog>
            <LoginForm />
        </LoginDialog>
    );
}
