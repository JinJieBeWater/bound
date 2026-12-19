import { context, View, type JSX } from "nsh";

/** How far the window's title row (sidebar toggle and book name) reaches in from the left while the sidebar is
 * collapsed and it sits over the main area; 0 while the sidebar holds it. */
export const TitleInset = context<() => number>(() => 0);

/** A page's row in the title bar's height, dragging the window: its content keeps clear of the title row on both
 * sides, so a centred column stays centred. */
export function TopBar(props: { children?: JSX.Element }) {
  const inset = TitleInset();
  return (
    <View
      desktop={{ windowDrag: true }}
      class="h-(--h-bar) items-center"
      style={{ paddingHorizontal: Math.max(24, inset()) }}
    >
      {props.children}
    </View>
  );
}
