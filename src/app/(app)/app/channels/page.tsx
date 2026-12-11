import { pageCtx } from "@/lib/auth";
import { OrgTabs } from "@/components/shell/OrgTabs";
import { ChannelsSection } from "@/components/ChannelsSection";
export default async function Channels(){await pageCtx('write');return <><OrgTabs/><ChannelsSection/></>}
