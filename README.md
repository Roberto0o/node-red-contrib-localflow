<img width="316" height="263" alt="Localflow node with multiple inputs and outputs" src="https://github.com/user-attachments/assets/604b6012-28ec-41b2-8b18-f111181fe824" />

# Localflow

`node-red-contrib-localflow`

Turn a group of Node-RED nodes into a single Localflow node. A Localflow can contain complex logic, expose multiple input and output ports, and be reused across different flows and use cases.

## Features

* Create no-code or low-code custom nodes from existing Node-RED nodes.
* Collapse a group of nodes into a single Localflow node.
* Edit and maintain the internal flow in a dedicated workspace.
* Add multiple input and output ports.
* Configure the Localflow name, description, environment variables, colour, and appearance through the standard node editor.
* Copy and paste an entire Localflow as a single logical node.
* View the internal nodes of a Localflow through the Node-RED explorer.

## Usage

### 1. Create or select a group

Create a new group or select an existing group in your flow.

<img width="924" height="171" alt="Selected Node-RED group" src="https://github.com/user-attachments/assets/b77ce445-bc79-44bb-9199-92ff5a8a1530" />

### 2. Create the Localflow

Right-click the group and select **Create Localflow**.

<img width="270" height="183" alt="Create Localflow context menu option" src="https://github.com/user-attachments/assets/1e9729e1-019c-49e9-958d-414eb346208b" />

### 3. Use the collapsed Localflow node

The group will collapse into a single Localflow node.

<img width="722" height="218" alt="Collapsed Localflow node" src="https://github.com/user-attachments/assets/8a98e302-3a24-4815-a1e4-fbe0c7e0cc16" />

### 4. Open the Localflow workspace

Double-click the Localflow node and select **Edit Localflow**.

<img width="444" height="179" alt="Edit Localflow button" src="https://github.com/user-attachments/assets/d72cdf25-c700-4930-b784-e78545a87395" />

### 5. Edit the internal flow

Make any necessary changes to the internal nodes and wiring using the dedicated Localflow workspace.

<img width="733" height="283" alt="Localflow editing workspace" src="https://github.com/user-attachments/assets/31a7d147-914d-47b0-ac3d-3ca062cbd9d5" />

### 6. Add or remove ports

Use the input and output controls in the workspace toolbar to add or remove Localflow ports.

<img width="829" height="248" alt="Localflow input and output toolbar controls" src="https://github.com/user-attachments/assets/570f3072-9a89-4d64-af24-e9a08aed47ae" />

### 7. Return to the main flow

Return to the Localflow node in your main flow. The node should now display the corresponding number of input and output ports.

<img width="671" height="219" alt="Localflow node with added ports" src="https://github.com/user-attachments/assets/51fa9c1d-3da6-44fc-90e3-313dd02bb37f" />

### 8. Connect the Localflow

Connect the Localflow ports to the surrounding nodes in your main flow.

<img width="641" height="203" alt="Connected Localflow node" src="https://github.com/user-attachments/assets/bc5af29f-d9a2-4364-a416-394b94ea5b3c" />

### 9. Customise the appearance

Double-click the Localflow node, open the **Appearance** tab, and customise the node to your liking.

<img width="653" height="229" alt="Localflow appearance settings" src="https://github.com/user-attachments/assets/90fe37e2-a45c-4f55-878c-0eca2a01ba45" />

### 10. Name the ports

Edit the Localflow port names to describe the purpose of each input and output.

<img width="316" height="263" alt="Localflow port name settings" src="https://github.com/user-attachments/assets/89c752d1-47f8-4705-b54d-b91c8c9dd61b" />

Hover over an input or output port to view its configured name.

<img width="391" height="196" alt="Localflow port name tooltip" src="https://github.com/user-attachments/assets/4eb81298-aa65-46e0-bfc8-98114c9337b2" />

### 11. Delete a Localflow

Delete a Localflow using the Delete key or the editor's delete button.

> **Warning:** Deleting a Localflow also deletes all of its internal nodes.

<img width="390" height="136" alt="Delete Localflow confirmation" src="https://github.com/user-attachments/assets/e652b9e5-6130-4a8e-8c3e-d929afbe2bb2" />

## Behaviour

A Localflow is an asynchronous, collapsible flow. When a Localflow has multiple input ports, each port is triggered independently.

Multiple inputs can therefore be used for different functions, actions, or execution paths. However, they do not automatically run together or wait for one another. This follows Node-RED's asynchronous, message-based behaviour.

The Node-RED explorer displays each Localflow with an expandable list of its internal nodes.

<img width="177" height="301" alt="Localflow in the Node-RED explorer" src="https://github.com/user-attachments/assets/744e1239-e905-4c62-a234-58add88f027c" />

Internally, a Localflow remains a group of standard Node-RED nodes with additional visual layers and controls. It can be copied between flows, renamed, shared, and managed as a single logical node.

<img width="260" height="198" alt="Copied Localflow nodes" src="https://github.com/user-attachments/assets/d911039a-022c-4f9a-a086-22de91da2092" />

Localflow input and output boundary nodes pass messages through unchanged.

Localflow relies on native Node-RED nodes, features, and runtime behaviour wherever possible. If the plugin is uninstalled, the internal flow remains available and can continue working after the unknown Localflow node has been removed.

## Requirements

* Node-RED 5.0 or newer
* Node.js 22.9 or newer

## License

Licensed under the [MIT License](LICENSE).
