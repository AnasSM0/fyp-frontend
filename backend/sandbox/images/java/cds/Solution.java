// Training input for the image's class-data-sharing archive (see ../Dockerfile):
// typical candidate code, so the classes javac and the run need are pre-loaded.
import java.util.*;
import java.util.stream.*;

class Solution {
    public Result summarize(List<Integer> nums, Optional<Integer> limit, Map<String, String> labels) {
        List<Integer> items = new ArrayList<>(nums);
        Collections.sort(items);
        if (limit.isPresent() && limit.get() < items.size()) {
            items = items.subList(0, limit.get());
        }
        Map<String, Integer> seen = new HashMap<>();
        for (String key : labels.keySet()) {
            seen.merge(key, 1, Integer::sum);
        }
        int total = items.stream().mapToInt(Integer::intValue).sum();
        String note = "total=" + total + " labels=" + seen.size();
        System.out.println(note);
        int[] copy = items.stream().mapToInt(n -> n * 2).toArray();
        Arrays.sort(copy);
        StringBuilder text = new StringBuilder();
        for (int n : copy) {
            text.append(n).append(',');
        }
        Deque<Integer> stack = new ArrayDeque<>(items);
        PriorityQueue<Integer> heap = new PriorityQueue<>(Comparator.reverseOrder());
        heap.addAll(stack);
        Set<String> words = new TreeSet<>(Arrays.asList(text.toString().split(",")));
        if (words.isEmpty() && heap.isEmpty()) {
            throw new IllegalStateException("empty");
        }
        return new Result(items.stream().collect(Collectors.toList()), total);
    }
}
