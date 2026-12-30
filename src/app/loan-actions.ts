import type { LoanActions } from "@/components/loan-view";
import { acceptTermsAction, answerChangeAction, answerPaymentAction, dropTermsAction, inviteLinkAction, markPaymentAction } from "./actions";

/** What the buttons on a loan do on the live site. The demo has its own, which never leave the browser. */
export const loanActions: LoanActions = {
  mark: markPaymentAction, answer: answerPaymentAction, acceptTerms: acceptTermsAction, dropTerms: dropTermsAction, answerChange: answerChangeAction, invite: inviteLinkAction,
};
