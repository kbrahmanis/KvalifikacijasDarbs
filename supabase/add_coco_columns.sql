BEGIN;

ALTER TABLE public.images
    ADD COLUMN coco_heatmap_paths TEXT[],
    ADD COLUMN coco_overlay_paths TEXT[],
    ADD COLUMN coco_predictions JSONB,
    ADD CONSTRAINT images_coco_fields_match CHECK (
        CASE
            WHEN coco_heatmap_paths IS NULL
             AND coco_overlay_paths IS NULL
             AND coco_predictions IS NULL THEN TRUE
            WHEN coco_heatmap_paths IS NULL
              OR coco_overlay_paths IS NULL
              OR coco_predictions IS NULL THEN FALSE
            WHEN jsonb_typeof(coco_predictions) <> 'array' THEN FALSE
            ELSE cardinality(coco_heatmap_paths) = 5
             AND cardinality(coco_overlay_paths) = 5
             AND jsonb_array_length(coco_predictions) = 5
        END
    );

COMMIT;
