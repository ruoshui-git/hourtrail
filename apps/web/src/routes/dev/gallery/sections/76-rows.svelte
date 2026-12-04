<script lang="ts">
	import { GapRow, WorkItemRow } from '$lib/components/index.domain';
	const noop = () => {};
</script>

<section>
	<h2>Rows</h2>
	<div class="columns">
		<div class="stack">
			<h3>Work item rows</h3>
			<WorkItemRow
				name="库存管理系统开发"
				typeColor="lake"
				typeName="Work"
				projectName="Inventory Software"
				pinned
				onstart={noop}
				onopen={noop}
				onpin={noop}
				onmove={noop}
				canMoveDown
			/>
			<WorkItemRow
				name="修复洗手台"
				typeColor="saffron"
				typeName="Volunteer"
				pending
				onstart={noop}
				onopen={noop}
				onpin={noop}
			/>
			<WorkItemRow
				name="Quarterly volunteer coordination and event preparation"
				typeColor="fern"
				typeName="Volunteer"
				projectName="Community hall"
				onstart={noop}
				onopen={noop}
			/>
			<WorkItemRow
				name="Building maintenance"
				typeColor="slate"
				typeName="Overhead"
				disabled
				onstart={noop}
				onopen={noop}
			/>
		</div>
		<div class="stack">
			<h3>Gap rows</h3>
			<GapRow durationLabel="1h 30m" rangeLabel="10:30 AM to 12:00 PM" onadd={noop} />
			<GapRow durationLabel="25m" rangeLabel="4:05 PM to 4:30 PM" onadd={noop} />
		</div>
	</div>
</section>
