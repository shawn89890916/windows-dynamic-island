import { useLayoutEffect, useRef, useState } from "react";

/** Observe the layout box in CSS pixels, without counting animated transforms. */
export function useLayoutBox<T extends HTMLElement>() {
	const ref = useRef<T>(null);
	const [box, setBox] = useState({ width: 0, height: 0 });
	useLayoutEffect(() => {
		const element = ref.current;
		if (!element) return;
		const read = () => {
			const { clientWidth: width, clientHeight: height } = element;
			setBox((previous) => (previous.width === width && previous.height === height ? previous : { width, height }));
		};
		read();
		const observer = new ResizeObserver(read);
		observer.observe(element);
		return () => observer.disconnect();
	}, []);
	return { ref, ...box };
}
